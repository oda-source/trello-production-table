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
  const t = !preview && window.TrelloPowerUp ? window.TrelloPowerUp.iframe() : null;
  const KEY = 'productionTableViewV1';
  let cards = [], lists = [], board = {}, state = P.sanitizeState(null), ready = false;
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
    if (refreshing) { queued=true; return; }
    refreshing=true; $('refresh').disabled=true;
    try {
      let data;
      if (preview) data=previewData();
      else if (t) {
        const [b,l,c] = await Promise.all([t.board('id','name','members','labels'),t.lists('id','name'),t.cards('id','name','idList','labels','members','due','dueComplete','closed','url','shortLink','cover')]);
        data={board:b,lists:l,cards:c};
      } else throw new Error('SDK unavailable');
      board=data.board||{}; lists=Array.isArray(data.lists)?data.lists:[]; cards=Array.isArray(data.cards)?data.cards:[];
      if (first) await restore();
      const position=first?state.scrollTop:$('scroll').scrollTop;
      fillLists(); fillAssignees(); render(position); first=false; theme();
      notice(preview?'プレビュー：架空データで操作を確認できます。':'');
    } catch (_) {
      notice('Trelloから一覧を取得できませんでした。対象ボードのPower-Upから開き、更新ボタンで再試行してください。');
      if(first)$('count').textContent='取得できませんでした';
    } finally { refreshing=false; $('refresh').disabled=false; if(queued){queued=false;refresh();} }
  }
  $('refresh').addEventListener('click',refresh);
  if(t){ t.render(refresh); theme(); }
  else refresh();
})();
