(() => {
  'use strict';
  const P = window.ProductionTable;
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => {
    const x = document.createElement(tag);
    if (cls) x.className = cls;
    if (text !== undefined) x.textContent = text;
    return x;
  };
  const preview = document.documentElement.hasAttribute('data-preview');
  const R=window.ProductionRestColors;
  const C=window.ProductionSharedColors;
  const keyStores=[];
  try {keyStores.push(window.localStorage);}catch(_){}
  try {keyStores.push(window.sessionStorage);}catch(_){}
  let appKey=R.readKey(keyStores);
  const t = !preview && window.TrelloPowerUp ? window.TrelloPowerUp.iframe(appKey?{appKey,appName:'制作カード一覧'}:{}) : null;
  let restClient=null, sessionToken='', restMessage='', restNeedsAuth=!!appKey, authBusy=false, restColorCount=0, restMatched=0;
  let authLoaded=false, authPersistence='', storedMember='', restSucceeded=false;
  const bounded=(work,ms=7000)=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('timeout')),ms);
    Promise.resolve(work).then(v=>{clearTimeout(timer);resolve(v);},e=>{clearTimeout(timer);reject(e);});
  });
  let restInit=null;
  if(t&&appKey) restInit=bounded(Promise.resolve().then(()=>t.getRestApi())).then(client=>{restClient=client;return client;}).catch(()=>null);

  const KEY = 'productionTableViewV1';
  let cards = [], lists = [], board = {}, state = P.sanitizeState(null), ready = false;
  let liveCards = [], snapshot = [], snapshotTime = '', sources = [];
  let shared=null, sharedError='', sharedCoverage=0, sharedAdded=0, restKnown=new Set();
  let sharedBoardId='';
  let storageKey = '', refreshing = false, queued = false, saveTimer, first = true, storageAvailable = false;
  const colors = {green:'#4bce97',yellow:'#f5cd47',orange:'#faa53d',red:'#f87168',purple:'#9f8fef',blue:'#579dff',sky:'#6cc3e0',lime:'#94c748',pink:'#e774bb',black:'#8590a2'};
  function notice(text) { $('notice').hidden = !text; $('notice').textContent = text || ''; }
  function theme() {
    if (!t) return;
    try { const c = t.getContext(); const mode = c.theme || c.initialTheme; if (mode === 'dark' || mode === 'light') document.documentElement.dataset.theme = mode; } catch (_) {}
  }
  function readLocal() {
    try { const s = sessionStorage.getItem(storageKey); storageAvailable = true; return s ? JSON.parse(s) : null; }
    catch (_) { storageAvailable = false; return null; }
  }
  function writeLocal() {
    if (!storageKey) return false;
    try { sessionStorage.setItem(storageKey, JSON.stringify(state)); return true; }
    catch (_) { storageAvailable = false; return false; }
  }
  async function saveNow() {
    if (!ready) return;
    clearTimeout(saveTimer);
    state.scrollTop = $('scroll').scrollTop;
    if (writeLocal() || !t) return;
    try { await t.set('board', 'private', KEY, P.sanitizeState(state)); } catch (_) { /* iframe still holds state; no shared writes */ }
  }
  function scheduleSave() {
    if (!ready) return;
    state.scrollTop = $('scroll').scrollTop;
    if (writeLocal()) return;
    clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 400);
  }
  async function restore() {
    if (t) {
      const context = t.getContext() || {};
      storageKey = `production-table:${board.id}:${context.member || 'member'}`;
    } else storageKey = 'production-table:preview';
    let saved = readLocal();
    if (!saved && t && !storageAvailable) {
      try { saved = await t.get('board', 'private', KEY, null); } catch (_) {}
    }
    state = P.sanitizeState(saved);
    $('search').value = state.search;
    ready = true;
  }
  function fillLists() {
    const sel = $('list');
    const frag = document.createDocumentFragment();
    const all = el('option', '', 'すべてのリスト'); all.value = ''; frag.append(all);
    [...lists].sort((a,b) => String(a.name).localeCompare(String(b.name),'ja',{numeric:true})).forEach(l => {
      const o = el('option','',l.name || '名称なし'); o.value=l.id; frag.append(o);
    });
    sel.replaceChildren(frag);
    if (state.list && !lists.some(l => l.id === state.list)) state.list = '';
    sel.value = state.list;
  }
  function labelMap() {
    return new Map((board.labels || []).filter(l => l && typeof l === 'object').map(l => [l.id,l]));
  }
  function memberId() {
    try {const m=t?.getContext()?.member;return typeof m==='string'?m:m?.id||'';}catch(_){return '';}
  }
  function refreshRestControls() {
    // Keep the ordinary toolbar clean once REST authorization has been saved
    // and verified. On failure or expiry, make setup available again.
    const sharedOnly=!!shared&&!appKey;
    $('rest-settings').hidden=preview||!t||sharedOnly||(restSucceeded && !restNeedsAuth && authPersistence==='本人専用保存済み');
    $('rest-auth').hidden=preview||!appKey||(!restNeedsAuth&&!!sessionToken);
    $('rest-auth').disabled=authBusy||!ready;
    $('rest-status').textContent=preview?'':sharedOnly?'ボード共有を利用中（API設定不要）':(restMessage||(!appKey?'共有待ち':'REST接続確認中'))+(authPersistence?'｜'+authPersistence:'');
  }
  async function clearPrivateAuth() {
    if(!t||!memberId())return false;
    try {
      await bounded(t.remove('member','private',R.AUTH_RECORD));
      const value=await bounded(t.get('member','private',R.AUTH_RECORD,null));
      return !value;
    }catch(_){return false;}
  }
  async function readPrivateAuth() {
    if(authLoaded)return;
    authLoaded=true;
    const member=memberId();if(!t||!member){authLoaded=false;return;}
    try {
      const record=R.authRecord(await bounded(t.get('member','private',R.AUTH_RECORD,null)),appKey,member);
      if(record){
        appKey=record.key;sessionToken=record.token;storedMember=member;authPersistence='本人専用保存済み';
        R.saveKey(appKey,keyStores);
      }
    }catch(_){authLoaded=false;}
  }
  async function persistToken(token) {
    const member=memberId();
    const record={key:appKey,token,member};
    if(!member)return false;
    try {
      await bounded(t.set('member','private',R.AUTH_RECORD,record));
      const saved=R.authRecord(await bounded(t.get('member','private',R.AUTH_RECORD,null)),appKey,member);
      if(saved?.token===token){storedMember=member;authPersistence='本人専用保存済み';return true;}
    }catch(_){}
    authPersistence='今回のみ有効（非公開保存を確認できません）';
    return false;
  }
  $('rest-settings').addEventListener('click',()=>{
    $('rest-key').value=appKey; $('rest-setting-message').textContent=''; $('rest-dialog').showModal();
  });
  $('rest-close').addEventListener('click',()=>$('rest-dialog').close());
  $('rest-save').addEventListener('click',async()=>{
    const key=$('rest-key').value.trim();
    if(!R.validKey(key)) { $('rest-setting-message').textContent='32文字のAPIキーを入力してください。';return; }
    if(!R.saveKey(key,keyStores)) {$('rest-setting-message').textContent='ブラウザの保存が許可されていないため、設定できませんでした。';return;}
    if(key!==appKey&&appKey){await clearPrivateAuth();if(restClient)try{await bounded(restClient.clearToken());}catch(_){}}
    saveNow().finally(()=>window.location.reload());
  });
  $('rest-reset').addEventListener('click',async()=>{
    const cleared=await clearPrivateAuth();
    if(!cleared){$('rest-setting-message').textContent='非公開の認証保存を解除できませんでした。Trelloのアカウント設定からPower-Upの許可を取り消してください。';return;}
    if(restClient) {try{await bounded(restClient.clearToken());}catch(_){}}
    sessionToken='';R.removeKey(keyStores);await saveNow();window.location.reload();
  });
  $('rest-auth').addEventListener('click',()=>{
    if(!appKey||!ready||authBusy)return;
    // No SDK popup callback: the user receives the token from Trello's
    // official authorization page and pastes it only into the masked field.
    $('token-issue').href=R.authorizeURL(appKey);
    $('rest-token').value='';$('token-message').textContent='';
    $('token-dialog').showModal();
  });
  $('token-close').addEventListener('click',()=>{
    $('rest-token').value='';$('token-dialog').close();
  });
  $('token-dialog').addEventListener('close',()=>$('rest-token').value='');
  $('token-save').addEventListener('click',async()=>{
    if(authBusy)return;
    if(refreshing){$('token-message').textContent='一覧の更新が終わってから接続してください。';return;}
    const token=$('rest-token').value.trim();
    if(!R.validToken(token)){$('token-message').textContent='Trelloの認証画面に表示された長いトークンを入力してください。';return;}
    if(token===appKey){$('token-message').textContent='APIキーではなく、Trelloの許可後に発行されたトークンを入力してください。';return;}
    const b=board.id, member=memberId();
    authBusy=true;$('token-save').disabled=true;$('token-message').textContent='本人確認・ボード接続中…';refreshRestControls();
    try {
      await R.validateMember(member,appKey,token);
      const remote=await R.fetchCovers(b,appKey,token);
      if(board.id!==b||memberId()!==member)throw new Error('context changed');
      sessionToken=token;storedMember=member;restNeedsAuth=false;
      $('rest-token').value='';
      const saved=await persistToken(token);
      if(board.id!==b||memberId()!==member){sessionToken='';storedMember='';throw new Error('context changed');}
      $('token-dialog').close();
      restMessage='REST認証済み';
      const data=applyRestResult({board,lists,cards:liveCards,sources},remote);
      await syncShared(data);
      setLiveData(data);
      fillAssignees();render();showColorStatus();
      // Read back from the API again on the next regular refresh.
      if(!saved)notice('色情報は取得できましたが、Trelloの本人専用保存を確認できません。現在の一覧のみ有効です。');
    }catch(e){$('token-message').textContent=R.errorMessage(e);restNeedsAuth=true;}
    finally{authBusy=false;$('token-save').disabled=false;refreshRestControls();if(queued&&!refreshing){queued=false;refresh();}}
  });
  function applyRestResult(data,remote) {
    restSucceeded=true;
    const ids=new Set((data.cards||[]).map(c=>c.id));
    const matched=remote.filter(c=>ids.has(c.id));
    restMatched=matched.length;restColorCount=matched.filter(c=>P.coverColor(c)).length;
    const merged=R.mergeAuthoritative(data.cards,matched);
    restMessage='REST取得 '+restColorCount+'色 / '+restMatched+'カード';
    if(!restMatched&&data.cards?.length)restMessage+='（cover項目なし）';
    const newSources=[...(data.sources||[]),'REST /board/cards'];
    return {...data,cards:merged,sources:newSources,restKnown:matched.map(c=>c.id),
      sharedCandidate:C.build(data.board.id,data.cards,matched,P.coverColor)};
  }
  async function getRestColors(data) {
    restMatched=0;restColorCount=0;restSucceeded=false;
    await readPrivateAuth();
    const member=memberId();
    if(storedMember&&storedMember!==member){sessionToken='';storedMember='';authPersistence='';authLoaded=false;await readPrivateAuth();}
    if(!appKey) {restMessage='REST未設定';return data;}
    let token=sessionToken;
    // Migrate an already-working V1.5 token, if the SDK can return one.
    if(!token) {
      const client=restClient||await restInit;
      if(client)try{token=await bounded(client.getToken());}catch(_){}
    }
    if(!R.validToken(token)||token===appKey){restNeedsAuth=true;restMessage='REST未認証：「認証を完了」でトークンを登録';return data;}
    try {
      if(!sessionToken){
        await R.validateMember(member,appKey,token);
      }
      const remote=await R.fetchCovers(data.board.id,appKey,token);
      if(!sessionToken){sessionToken=token;storedMember=member;await persistToken(token);}
      restNeedsAuth=false;
      return applyRestResult(data,remote);
    }catch(e){
      restNeedsAuth=e?.status===401||e?.status===403||e?.code==='member-mismatch';
      if(e?.status===401||e?.code==='member-mismatch'){
        sessionToken='';storedMember='';authPersistence='';await clearPrivateAuth();
      }
      restMessage=R.errorMessage(e);return data;
    }
  }
  async function syncShared(data) {
    if(preview||!t||!data.board?.id)return;
    const bid=data.board.id;
    if(sharedBoardId!==bid){shared=null;sharedBoardId=bid;}
    sharedError='';
    try {
      const raw=await bounded(t.get('board','shared',C.KEY,null));
      shared=C.read(raw,bid);
      if(raw&&!shared)sharedError='共有色データを確認できません。';
    }catch(_){sharedError='共有色の読込に失敗しました。';}
    const next=data.sharedCandidate;
    if(!next){
      if(restSucceeded&&restMatched<(data.cards||[]).filter(c=>c&&!c.closed).length)
        sharedError='REST取得が一部のみのため、前回の共有色を維持しています。';
      return;
    }
    if(!C.shouldWrite(next,shared?.record))return;
    try {
      if(typeof t.memberCanWriteToModel==='function'&&!(await bounded(Promise.resolve(t.memberCanWriteToModel('board')))))
        throw new Error('permission');
      await bounded(t.set('board','shared',C.KEY,next));
      const saved=C.read(await bounded(t.get('board','shared',C.KEY,null)),bid);
      if(!saved||saved.record.at<next.at||saved.record.rows!==next.rows)throw new Error('verification');
      shared=saved;sharedError='';
    }catch(_){
      sharedError='共有色の保存を確認できません。ボードの編集権限・保存容量・通信状態を確認してください。';
    }
  }
  function mergeDisplayColors() {
    const result=C.apply(liveCards,shared,restKnown,P.coverColor);
    sharedCoverage=result.coverage;sharedAdded=result.added;
    cards=P.mergeCoverColors(result.cards,snapshot.filter(c=>!result.known.has(c.id)));
  }
  function setLiveData(data) {
    board=data.board||{};lists=Array.isArray(data.lists)?data.lists:[];
    liveCards=Array.isArray(data.cards)?data.cards:[];sources=data.sources||['preview'];
    restKnown=new Set(data.restKnown||[]);
    mergeDisplayColors();
  }
  function sharedTime() {
    return shared?new Intl.DateTimeFormat('ja-JP',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(shared.record.at)):'';
  }
  function showColorStatus() {
    const stats=P.colorStats(cards,lists,labelMap());
    const live=P.colorStats(liveCards,lists,labelMap());
    const palette={pink:'ピンク',yellow:'黄色',lime:'黄緑',blue:'青',black:'灰色',orange:'オレンジ',red:'赤',purple:'紫',sky:'水色',green:'緑'};
    const counts=Object.entries(stats.counts).map(([color,n])=>palette[color]+n+'件').join(' / ');
    const total=liveCards.filter(c=>c&&!c.closed).length;
    const manualAdded=Math.max(0,stats.withColor-live.withColor-sharedAdded);
    const sharedLabel=shared?'｜共有 '+sharedCoverage+'/'+total+'カード（色補完 '+sharedAdded+'件・'+sharedTime()+'確認）':'';
    $('color-status').textContent='色取得 '+live.withColor+' / '+total+'件（API）'+sharedLabel+(manualAdded?' ＋JSON補完 '+manualAdded+'件':'')+(counts?'｜'+counts:'')+'｜V1.7.0';
    $('color-status').title='取得経路：'+sources.join(' → ')+(shared?' → ボード共有':'')+'｜カバー項目あり '+live.coverField+'件';
    $('color-map').textContent=stats.mappings.map(m=>m.name+'：'+m.people.join('・')+(m.people.length>1?'（重複・色判定保留）':'')).join(' / ') || '色の対応なし';
    const automaticColors=total===0||live.withColor>=total||(restSucceeded&&restMatched>=total)||(shared&&sharedCoverage>=total);
    $('color-import').hidden=preview||automaticColors||!!shared;
    $('color-clear').hidden=!snapshot.length;
    refreshRestControls();
    if(preview)notice('プレビュー：架空データで操作を確認できます。');
    else if(sharedError)notice(sharedError);
    else if(!restSucceeded&&shared&&sharedCoverage<total)
      notice('未同期のカードが '+(total-sharedCoverage)+'件あります。認証済みの利用者がこのボードの制作カード一覧を更新すると共有されます。');
    else if(!restSucceeded&&shared&&Date.now()-shared.record.at>C.STALE_MS)
      notice('共有色は '+sharedTime()+' 時点の情報です。色が変更されている場合は認証済みの利用者が一覧を更新してください。');
    else if(!shared&&!restSucceeded&&liveCards.length&&!live.withColor)
      notice(snapshot.length?'JSONの色を補完しています。最新色の共有には認証済みの利用者による更新が必要です。':
        (appKey?'色の共有には、認証済みの利用者が一覧を更新してください。認証する場合は「認証を完了」で登録できます。':'共有色はまだありません。認証済みの利用者がこのボードの一覧を開いて更新すると、他の利用者はAPI設定なしで使えます。'));
    else if(!automaticColors&&!restSucceeded&&!shared&&liveCards.length)
      notice('一部の色情報は未取得です。認証済みの利用者が一覧を更新すると共有されます。');
    else if(manualAdded)notice('不足分は読み込んだJSONの色で補完しています。');
    else notice('');
  }
  function applySnapshot() {
    mergeDisplayColors();
    fillAssignees(); render(); showColorStatus();
  }
  $('color-import').addEventListener('click',()=>$('color-file').click());
  $('color-file').addEventListener('change',async e=>{
    const file=e.target.files?.[0]; e.target.value='';
    if (!file) return;
    try {
      const data=JSON.parse(await file.text());
      const result=P.snapshotColors(data,board.id);
      if (!result.length) throw new Error('JSON内に単色カバーがありません。');
      snapshot=result; snapshotTime=new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'});
      applySnapshot();
    } catch (error) { notice('色データを読み込めませんでした：'+String(error.message||error)); }
  });
  $('color-clear').addEventListener('click',()=>{snapshot=[];snapshotTime='';applySnapshot();});
  function fillAssignees() {
    const sel = $('assignee');
    const {options, unassigned} = P.assigneeOptions(cards, labelMap(), P.DEFAULT_EXCLUSIONS, lists);
    const frag = document.createDocumentFragment();
    const all = el('option', '', 'すべての担当者'); all.value = ''; frag.append(all);
    for (const item of options) {
      const o = el('option', '', `${item.name}（${item.count}件）`); o.value = item.value; frag.append(o);
    }
    const none = el('option', '', `担当者未設定（${unassigned}件）`); none.value = P.UNASSIGNED; frag.append(none);
    // Reset obsolete selections (including the v1.1 alphabetic labels).
    // A valid personal list remains selectable even if it has zero cards.
    if (state.assignee && state.assignee !== P.UNASSIGNED && !options.some(o => o.value === state.assignee)) {
      state.assignee = '';
    }
    sel.replaceChildren(frag); sel.value = state.assignee;
  }
  function cardURL(c) {
    try { const u = new URL(c.url || `https://trello.com/c/${encodeURIComponent(c.shortLink || '')}`); return u.protocol === 'https:' && u.hostname === 'trello.com' && /^\/c\/[a-zA-Z0-9]+(?:\/|$)/.test(u.pathname) ? u.href : ''; }
    catch (_) { return ''; }
  }
  function memberName(m, byId) {
    if (typeof m === 'string') m = byId.get(m) || {id:m};
    return m?.fullName || m?.username || m?.initials || 'メンバー';
  }
  function labelValue(l, byId) { return typeof l === 'string' ? byId.get(l) || {} : l || {}; }
  function appendLabels(td, card, byId) {
    const group = el('div','label-group');
    for (const x of (card.labels || [])) {
      const label = labelValue(x, byId);
      const rawColor = String(label.color || '');
      const color = rawColor.split('_')[0];
      const tag = el('span','tag'); const dot=el('i');
      dot.style.setProperty('--dot', colors[color] || '#8993a4');
      tag.append(dot, document.createTextNode(label.name || (rawColor ? 'ラベル' : '名称なし'))); group.append(tag);
    }
    td.append(group.childElementCount ? group : el('span','muted','—'));
  }
  async function openCard(c) {
    if (preview) {
      $('demo-title').textContent = c.name;
      $('demo-card').showModal(); return;
    }
    if (!t) return;
    // Keep the existing board bar mounted. Persist view before asking Trello to open its card.
    await saveNow();
    try { await t.showCard(c.id); }
    catch (_) { notice('カードを開けませんでした。更新して再度お試しください。右端の ↗ から別タブで開くこともできます。'); }
  }
  function render(restoreScroll = null) {
    const position = restoreScroll === null ? $('scroll').scrollTop : restoreScroll;
    const listNames = new Map(lists.map(l => [l.id,l.name]));
    const members = new Map((board.members || []).filter(m => m && typeof m === 'object').map(m => [m.id,m]));
    const labels = labelMap();
    const result = P.selectCards(cards,state,P.DEFAULT_EXCLUSIONS,labels,lists);
    const frag = document.createDocumentFragment();
    for (const c of result.rows) {
      const row = el('tr');
      const name = el('td'); const url = cardURL(c);
      const link = el('a','card-link',c.name || '（無題）');
      link.href = url || '#'; link.title = c.name || '';
      link.addEventListener('click', e => {
        if (url && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return;
        e.preventDefault(); openCard(c);
      });
      const cover=P.coverColor(c);
      if (cover && colors[cover]) {
        const dot=el('span','tag'); dot.style.marginRight='6px'; dot.style.display='inline-block';
        const swatch=el('i');swatch.style.setProperty('--dot', colors[cover]);swatch.style.marginRight='0';dot.append(swatch);
        dot.title='カバー色：'+cover; dot.setAttribute('aria-label','カバー色：'+cover); link.prepend(dot);
      }
      name.append(link); row.append(name,el('td','',listNames.get(c.idList) || '—'));
      const tagCell=el('td'); appendLabels(tagCell,c,labels); row.append(tagCell);
      const people=el('td'); const group=el('div','members');
      for (const m of (c.members || [])) { const n=memberName(m,members); const span=el('span','member',n); span.title=n; group.append(span); }
      people.append(group.childElementCount ? group : el('span','muted','—')); row.append(people);
      const due = el('td',`due${c.dueComplete ? ' done' : ''}`,`${c.dueComplete && c.due ? '✓ ' : ''}${P.formatDue(c.due)}`); row.append(due);
      const tab=el('td');
      if (url && !preview) { const a=el('a','open-tab','↗'); a.href=url; a.target='_blank'; a.rel='noopener noreferrer'; a.title='別タブで開く'; a.setAttribute('aria-label',`${c.name}を別タブで開く`); tab.append(a); }
      row.append(tab); frag.append(row);
    }
    $('rows').replaceChildren(frag);
    $('empty').hidden = result.rows.length !== 0;
    $('count').textContent = `${result.rows.length}件 / 制作カード ${result.productionCount}件（除外 ${result.excludedCount}件）`;
    $('board-name').textContent = board.name || '';
    $('asc').setAttribute('aria-pressed',String(state.order === 'asc'));
    $('desc').setAttribute('aria-pressed',String(state.order === 'desc'));
    $('name-head').setAttribute('aria-sort',state.order === 'asc' ? 'ascending' : 'descending');
    $('arrow').textContent = state.order === 'asc' ? '↑' : '↓';
    $('scroll').scrollTop=position;
  }
  function setOrder(order) { state.order=order; render(0); scheduleSave(); }
  $('asc').addEventListener('click',()=>setOrder('asc'));
  $('desc').addEventListener('click',()=>setOrder('desc'));
  $('name-sort').addEventListener('click',()=>setOrder(state.order==='asc'?'desc':'asc'));
  $('search').addEventListener('input',e=>{state.search=e.target.value; render(0); scheduleSave();});
  $('list').addEventListener('change',e=>{state.list=e.target.value;render(0);scheduleSave();});
  $('assignee').addEventListener('change',e=>{state.assignee=e.target.value;render(0);scheduleSave();});
  $('scroll').addEventListener('scroll',scheduleSave,{passive:true});
  window.addEventListener('pagehide',()=>{ if(ready){state.scrollTop=$('scroll').scrollTop;writeLocal();} });
  const previewData = () => ({board:{id:'demo',name:'サンプル（実データではありません）',members:[]},lists:[{id:'a',name:'制作中'},{id:'b',name:'校了🎉'},{id:'c',name:'共有事項'},{id:'p1',name:'佐藤さま'},{id:'p2',name:'田中さま'},{id:'p3',name:'鈴木さま'},{id:'p4',name:'山田さま'}],cards:[
    '12/2PM外出','12/14休み','12/2-4出張','件名','校了日','hhms→内容確認','4K960AA_サンプルA','4K588AA_サンプルB','4K552AA_サンプルC','2K181AA_サンプルD','4K257XX_サンプルE','6K865_サンプルF','4K9AA_サンプルG','4K10AA_サンプルH','表紙_A4','ウラ表紙_A4','挨拶状_A4','QR添付カード','桜特集ページ扉_A3'
  ].map((name,i)=>({id:`demo${i}`,name,idList:i<6?'c':i===6?'p1':i===7?'p2':i%2?'a':'b',closed:false,labels:i>5?[{name:'制作',color:'blue'},{name:'sample-a',color:'green'},...(i%5===0||i===6?[]:[{name:['佐藤様','田中様','鈴木様'][i%3],color:'black'}]),...(i===9?[{name:'佐藤様',color:'black'}]:[])]:[],members:i>5?[{fullName:'担当者A'}]:[],due:i===7?'2027-01-05T03:00:00Z':null,dueComplete:false}))});
  async function refresh() {
    if (refreshing||authBusy) { queued=true; return; }
    refreshing=true; $('refresh').disabled=true;
    try {
      let data;
      if (preview) data=previewData();
      else if (t) {
        data=await P.fetchBoardCards(t);
        data=await getRestColors(data);
        await syncShared(data);
      } else throw new Error('SDK unavailable');
      if (board.id && board.id!==data.board?.id) { snapshot=[]; snapshotTime=''; }
      setLiveData(data);
      if (first) await restore();
      const position=first?state.scrollTop:$('scroll').scrollTop;
      fillLists(); fillAssignees(); render(position); first=false; theme();
      showColorStatus();
    } catch (_) {
      notice('Trelloから一覧を取得できませんでした。対象ボードのPower-Upから開き、更新ボタンで再試行してください。');
      if(first)$('count').textContent='取得できませんでした';
    } finally { refreshing=false; $('refresh').disabled=false; if(queued){queued=false;refresh();} }
  }
  $('refresh').addEventListener('click',refresh);
  refreshRestControls();
  if(t){
    t.render(refresh);theme();
    // An open list refreshes periodically; no background service or shared token.
    const poll=setInterval(()=>{if(!document.hidden&&!refreshing&&!authBusy)refresh();},60000);
    window.addEventListener('pagehide',()=>clearInterval(poll),{once:true});
  }
  else refresh();
})();
