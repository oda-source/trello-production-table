/* Read-only Trello REST API color retrieval. Neither key nor token is logged. */
(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
  else root.ProductionRestColors=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const KEY_STORAGE='production-table:trello-app-key';
  const validKey=value=>typeof value==='string'&&/^[a-f0-9]{32}$/i.test(value.trim());
  function readKey(stores) {
    for(const store of stores||[]) try {
      const key=store.getItem(KEY_STORAGE);
      if(validKey(key)) return key.trim();
    } catch (_) {}
    return '';
  }
  function saveKey(key,stores) {
    if(!validKey(key)) return false;
    let saved=false;
    for(const store of stores||[]) try {
      store.setItem(KEY_STORAGE,key.trim());
      if(store.getItem(KEY_STORAGE)===key.trim()) saved=true;
    }catch(_){}
    return saved;
  }
  function removeKey(stores) {
    for(const store of stores||[]) try {store.removeItem(KEY_STORAGE);}catch(_){}
  }
  function err(code,status) {
    const error=new Error(code);error.code=code;error.status=status;return error;
  }
  const AUTH_RECORD='production-table-rest-auth-v160';
  const validToken=value=>typeof value==='string'&&/^[A-Za-z0-9._~-]{32,512}$/.test(value.trim());
  function authorizeURL(key) {
    if(!validKey(key)) throw err('invalid-auth');
    const url=new URL('https://trello.com/1/authorize');
    for(const [k,v] of Object.entries({key:key.trim(),name:'制作カード一覧',scope:'read',expiration:'never',response_type:'token'}))url.searchParams.set(k,v);
    // Deliberately omit return_url and callback_method. Trello displays the
    // token on its own page, independent of iframe/popup storage.
    return url.href;
  }
  async function requestJson(url,key,token,fetcher=fetch) {
    if(!validKey(key)||!validToken(token)) throw err('invalid-auth');
    token=token.trim();
    if(url.origin!=='https://api.trello.com'||!(url.pathname==='/1/members/me'||/^\/1\/boards\/[a-zA-Z0-9]{8,64}\/cards$/.test(url.pathname)))throw err('invalid-endpoint');
    const controller=typeof AbortController!=='undefined'?new AbortController():null;
    const timer=controller?setTimeout(()=>controller.abort(),12000):null;
    try {
      const headers={Accept:'application/json',Authorization:'OAuth oauth_consumer_key="'+key.trim()+'", oauth_token="'+token+'"'};
      let response;
      try {
        response=await fetcher(url.href,{method:'GET',headers,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:controller?.signal});
      } catch(error) {
        // Some CORS configurations reject the Authorization header during
        // preflight. Only retry to the exact same official Trello API origin
        // using its documented query-parameter authorization; never navigate
        // to that URL, persist it or send it to another service.
        if(error?.name!=='TypeError'||controller?.signal.aborted) throw error;
        const retry=new URL(url.href);
        retry.searchParams.set('key',key.trim());retry.searchParams.set('token',token);
        response=await fetcher(retry.href,{method:'GET',headers:{Accept:'application/json'},credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error',signal:controller?.signal});
      }
      if(!response.ok) throw err('http',response.status);
      return await response.json();
    } catch(error) {
      if(error?.code) throw error;
      throw err(error?.name==='AbortError'?'timeout':'network');
    } finally {if(timer)clearTimeout(timer);}
  }
  async function fetchCovers(boardId,key,token,fetcher=fetch) {
    if(typeof boardId!=='string'||!/^[a-zA-Z0-9]{8,64}$/.test(boardId)) throw err('invalid-board');
    const url=new URL('https://api.trello.com/1/boards/'+encodeURIComponent(boardId)+'/cards');
    url.searchParams.set('fields','id,cover');
    const data=await requestJson(url,key,token,fetcher);
    if(!Array.isArray(data))throw err('invalid-response');
    return data.filter(c=>c&&typeof c.id==='string'&&Object.prototype.hasOwnProperty.call(c,'cover')).map(c=>({id:c.id,cover:c.cover}));
  }
  async function validateMember(expected,key,token,fetcher=fetch) {
    if(typeof expected!=='string'||!expected)throw err('no-member');
    const url=new URL('https://api.trello.com/1/members/me');
    url.searchParams.set('fields','id');
    const data=await requestJson(url,key,token,fetcher);
    if(!data||data.id!==expected)throw err('member-mismatch');
    return true;
  }
  function authRecord(raw,key,member) {
    if(!raw||raw.member!==member||!validKey(raw.key)||!validToken(raw.token))return null;
    if(key&&raw.key!==key)return null;
    return {member,key:raw.key,token:raw.token};
  }
  function mergeAuthoritative(cards,remote) {
    const byId=new Map((remote||[]).map(c=>[c.id,c.cover]));
    return (cards||[]).map(c=>c&&byId.has(c.id)?{...c,cover:byId.get(c.id)}:c);
  }
  function errorMessage(e) {
    if(e?.status===401) return '認証が有効ではありません。「認証を完了」で新しいトークンを登録してください。';
    if(e?.code==='member-mismatch') return 'トークンのTrelloアカウントが現在のボードのユーザーと異なります。';
    if(e?.code==='no-member') return '現在のTrelloユーザーを確認できません。';
    if(e?.code==='invalid-auth') return 'APIキーまたはトークンの形式が正しくありません。';
    if(e?.status===403) return 'REST APIの読み取り権限がありません。権限と組織設定を確認してください。';
    if(e?.status===429) return 'REST APIの呼出し上限に達しました。少し待って更新してください。';
    if(e?.status===404) return '対象ボードにREST APIからアクセスできません。';
    if(e?.code==='timeout') return 'REST APIの応答がタイムアウトしました。更新してください。';
    if(e?.code==='http') return 'REST API取得エラー（HTTP '+e.status+'）。';
    return 'REST APIから色を取得できません。ネットワーク、認証、許可されたオリジンを確認してください。';
  }
  return {AUTH_RECORD,validKey,validToken,authorizeURL,authRecord,readKey,saveKey,removeKey,fetchCovers,validateMember,mergeAuthoritative,errorMessage};
});
