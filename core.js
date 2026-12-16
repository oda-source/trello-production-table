/* Pure helpers, shared by the iframe, offline preview and regression tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ProductionTable = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const DEFAULT_EXCLUSIONS = Object.freeze(['外出', '休み', '出張', '件名', '校了日', '内容確認']);
  const collator = new Intl.Collator('ja', { numeric: true, sensitivity: 'base' });
  const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase('ja').trim();
  function excluded(name, terms = DEFAULT_EXCLUSIONS) {
    const text = normalize(name);
    return terms.some(term => normalize(term) && text.includes(normalize(term)));
  }
  function sanitizeState(value) {
    const v = value && typeof value === 'object' ? value : {};
    return {
      order: v.order === 'desc' ? 'desc' : 'asc',
      search: typeof v.search === 'string' ? v.search.slice(0, 150) : '',
      list: typeof v.list === 'string' ? v.list.slice(0, 100) : '',
      assignee: typeof v.assignee === 'string' ? v.assignee.slice(0, 200) : '',
      scrollTop: Number.isFinite(v.scrollTop) ? Math.max(0, v.scrollTop) : 0
    };
  }
  const UNASSIGNED = '@unassigned';
  function resolveLabel(value, byId = new Map()) {
    return typeof value === 'string' ? byId.get(value) || {} : value || {};
  }
  // The personal lists are the authoritative roster.  Only matching Japanese
  // honorific labels identify the same person on cards in other lists.
  function personKey(value, suffix) {
    const text = normalize(value);
    if (!text.endsWith(suffix)) return '';
    const base = text.slice(0, -suffix.length).trim();
    return base ? 'person:' + base : '';
  }
  // Confirmed from the user's board screenshot; only activate a mapping
  // when its corresponding personal list exists on the current board.
  const BOARD_COLORS = Object.freeze({
    'person:藤井':'pink', 'person:長嶺':'yellow', 'person:坂下':'blue',
    'person:濱口':'red', 'person:濵口':'red', 'person:浜口':'red',
    'person:宮崎':'orange', 'person:村山':'sky'
  });
  const COVER_COLORS = new Set(['pink','yellow','lime','blue','black','orange','red','purple','sky','green']);
  const COLOR_NAMES = {pink:'ピンク',yellow:'黄色',lime:'黄緑',blue:'青',black:'灰色',orange:'オレンジ',red:'赤',purple:'紫',sky:'水色',green:'緑'};
  function coverColor(card) {
    const cover = card?.cover;
    const raw = typeof cover === 'string' ? cover : cover?.color;
    if (typeof raw !== 'string') return '';
    const color = normalize(raw).replace(/_(?:light|dark)$/,'').replace(/^(?:light|dark)_/,'');
    return COVER_COLORS.has(color) ? color : '';
  }
  function assigneeRoster(lists = [], cards = [], byId = new Map()) {
    const people = new Map(), listKeys = new Map();
    for (const list of lists || []) {
      if (!list || !list.id || list.closed) continue;
      const name = String(list.name || '').trim();
      const key = personKey(name, 'さま');
      if (!key) continue;
      if (!people.has(key)) people.set(key, {value:key, name, count:0});
      listKeys.set(list.id, key);
    }
    const colorOwners = new Map();
    const fixed = new Set();
    const learn = (color, key) => {
      if (!color || color === 'black' || !key || !people.has(key)) return;
      if (!colorOwners.has(color)) colorOwners.set(color,new Set());
      colorOwners.get(color).add(key);
    };
    for (const key of people.keys()) {
      const color = BOARD_COLORS[key];
      if (color) { learn(color,key); fixed.add(color); }
    }
    // Learn colors for other people with unambiguous evidence. Never overwrite
    // the screenshot-confirmed mapping with an incidental card color.
    for (const card of cards || []) {
      if (!card || card.closed) continue;
      const color = coverColor(card);
      if (!color || fixed.has(color)) continue;
      const explicit = new Set();
      if (listKeys.has(card.idList)) explicit.add(listKeys.get(card.idList));
      for (const value of card.labels || []) {
        const key = personKey(resolveLabel(value,byId).name,'様');
        if (people.has(key)) explicit.add(key);
      }
      for (const key of explicit) if (!BOARD_COLORS[key]) learn(color,key);
    }
    return {people,listKeys,colorOwners};
  }
  // Supplement only missing/unknown cover colors, by exact card ID.
  function mergeCoverColors(cards, supplemental) {
    const byId = new Map((supplemental || []).filter(c=>c?.id && coverColor(c)).map(c=>[c.id,coverColor(c)]));
    return (cards || []).map(c => c && !coverColor(c) && byId.has(c.id) ?
      {...c,cover:{...(typeof c.cover==='object' && c.cover ? c.cover : {}),color:byId.get(c.id)}} : c);
  }
  function colorStats(cards, lists, byId = new Map()) {
    const counts = {};
    let withColor = 0, coverField = 0;
    for (const c of cards || []) {
      if (!c || c.closed) continue;
      if (Object.prototype.hasOwnProperty.call(c,'cover')) coverField++;
      const color = coverColor(c);
      if (color) { withColor++; counts[color]=(counts[color]||0)+1; }
    }
    const roster = assigneeRoster(lists,cards,byId);
    return {withColor,coverField,counts,mappings:[...roster.colorOwners.entries()].map(([color,keys])=>({
      color,name:COLOR_NAMES[color],people:[...keys].map(k=>roster.people.get(k).name)
    }))};
  }
  function needsCoverFallback(cards) {
    return cards.length>0 && (!cards.some(c=>coverColor(c)) || cards.some(c=>c && !Object.prototype.hasOwnProperty.call(c,'cover')));
  }
  async function fetchBoardCards(t) {
    const base=['id','name','idList','labels','members','due','dueComplete','closed','url','shortLink'];
    const sources=[];
    const readCards=async()=>{
      try { const result=await t.cards(...base,'cover'); sources.push('cards(cover)'); return result; }
      catch (_) { sources.push('cards(cover):取得不可'); return t.cards(...base); }
    };
    const [board,lists,primary] = await Promise.all([
      t.board('id','name','members','labels'), t.lists('id','name'),readCards()
    ]);
    let cards=Array.isArray(primary)?primary:[];
    if (needsCoverFallback(cards)) {
      try {
        const full=await t.cards('all');
        if (Array.isArray(full)) { cards=mergeCoverColors(cards,full); sources.push('cards(all)'); }
      } catch (_) { sources.push('cards(all):取得不可'); }
    }
    if (needsCoverFallback(cards)) {
      try {
        const nested=await t.lists('id','name','cards');
        const supplements=Array.isArray(nested)?nested.flatMap(l=>Array.isArray(l?.cards)?l.cards:[]):[];
        cards=mergeCoverColors(cards,supplements);
        sources.push('lists(cards)');
      } catch (_) { sources.push('lists(cards):取得不可'); }
    }
    return {board,lists,cards,sources};
  }
  function snapshotColors(raw, boardId) {
    if (!raw || !boardId || raw.id!==boardId || !Array.isArray(raw.cards)) throw new Error('現在のボードと同じJSONを選択してください。');
    return raw.cards.filter(c=>c?.id && !c.closed && coverColor(c)).map(c=>({id:c.id,cover:{color:coverColor(c)}}));
  }
  function assignees(card, byId = new Map(), roster = assigneeRoster()) {
    const names = new Map();
    const add = key => {
      if (key && roster.people.has(key)) names.set(key, roster.people.get(key).name);
    };
    add(roster.listKeys.get(card.idList));
    for (const value of (card.labels || [])) {
      const label = resolveLabel(value, byId);
      add(personKey(label.name, '様'));
    }
    if (!names.size) {
      const owners = roster.colorOwners?.get(coverColor(card));
      if (owners?.size === 1) add([...owners][0]);
    }
    return names;
  }
  function activeCards(cards, terms = DEFAULT_EXCLUSIONS) {
    return (cards || []).filter(c => c && c.id && !c.closed && !excluded(c.name, terms));
  }
  function assigneeOptions(cards, byId = new Map(), terms = DEFAULT_EXCLUSIONS, lists = []) {
    const roster = assigneeRoster(lists, cards, byId);
    let unassigned = 0;
    for (const card of activeCards(cards, terms)) {
      const names = assignees(card, byId, roster);
      if (!names.size) unassigned++;
      for (const key of names.keys()) roster.people.get(key).count++;
    }
    return {options: [...roster.people.values()].sort((a,b) => collator.compare(a.name,b.name)), unassigned};
  }
  function selectCards(cards, state, terms = DEFAULT_EXCLUSIONS, byId = new Map(), lists = []) {
    const s = sanitizeState(state);
    const queries = normalize(s.search).split(/\s+/).filter(Boolean);
    const active = activeCards(cards, terms);
    const roster = assigneeRoster(lists, cards, byId);
    const rows = active.filter(c => {
      if ((s.list && c.idList !== s.list) || !queries.every(q => normalize(c.name).includes(q))) return false;
      if (!s.assignee) return true;
      const names = assignees(c, byId, roster);
      return s.assignee === UNASSIGNED ? !names.size : names.has(s.assignee);
    });
    rows.sort((a, b) => (s.order === 'desc' ? -1 : 1) * (collator.compare(a.name || '', b.name || '') || collator.compare(a.id, b.id)));
    return { rows, excludedCount: (cards || []).filter(c => c && !c.closed && excluded(c.name, terms)).length, productionCount: active.length };
  }
  function formatDue(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) return '—';
    return new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  }
  return { DEFAULT_EXCLUSIONS, UNASSIGNED, normalize, excluded, sanitizeState, resolveLabel, coverColor, mergeCoverColors, colorStats, fetchBoardCards, snapshotColors, assigneeRoster, assignees, assigneeOptions, selectCards, formatDue };
});
