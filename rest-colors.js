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
  async function fetchCovers(boardId,key,token,fetcher=fetch) {
    if(typeof boardId!=='string'||!/^[a-zA-Z0-9]{8,64}$/.test(boardId)) throw err('invalid-board');
    if(!validKey(key)||typeof token!=='string'||!token||/[\r\n"\\]/.test(token)) throw err('invalid-auth');
    const url=new URL('https://api.trello.com/1/boards/'+encodeURIComponent(boardId)+'/cards');
    url.searchParams.set('fields','id,cover');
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
      const data=await response.json();
      if(!Array.isArray(data)) throw err('invalid-response');
      // Only exact card ID and explicit color cover data are retained.
      return data.filter(c=>c&&typeof c.id==='string'&&Object.prototype.hasOwnProperty.call(c,'cover'))
        .map(c=>({id:c.id,cover:c.cover}));
    } catch(error) {
      if(error?.code) throw error;
      throw err(error?.name==='AbortError'?'timeout':'network');
    } finally {if(timer)clearTimeout(timer);}
  }
  function mergeAuthoritative(cards,remote) {
    const byId=new Map((remote||[]).map(c=>[c.id,c.cover]));
    return (cards||[]).map(c=>c&&byId.has(c.id)?{...c,cover:byId.get(c.id)}:c);
  }
  function errorMessage(e) {
    if(e?.status===401) return '認証が有効ではありません。「色取得を許可」で再認証してください。';
    if(e?.status===403) return 'REST APIの読み取り権限がありません。権限と組織設定を確認してください。';
    if(e?.status===429) return 'REST APIの呼出し上限に達しました。少し待って更新してください。';
    if(e?.status===404) return '対象ボードにREST APIからアクセスできません。';
    if(e?.code==='timeout') return 'REST APIの応答がタイムアウトしました。更新してください。';
    if(e?.code==='http') return 'REST API取得エラー（HTTP '+e.status+'）。';
    return 'REST APIから色を取得できません。ネットワーク、認証、許可されたオリジンを確認してください。';
  }
  return {validKey,readKey,saveKey,removeKey,fetchCovers,mergeAuthoritative,errorMessage};
});
