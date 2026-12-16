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
  function assigneeRoster(lists = [], cards = []) {
    const people = new Map(), listKeys = new Map();
    for (const list of lists || []) {
      if (!list || !list.id || list.closed) continue;
      const name = String(list.name || '').trim();
      const key = personKey(name, 'さま');
      if (!key) continue;
      if (!people.has(key)) people.set(key, {value: key, name, count: 0});
      listKeys.set(list.id, key);
    }
    // Learn from covers in personal lists, including excluded schedule cards.
    const colorOwners = new Map();
    const learn = (color, key) => {
      color = normalize(color);
      if (!color || !key) return;
      if (!colorOwners.has(color)) colorOwners.set(color, new Set());
      colorOwners.get(color).add(key);
    };
    for (const card of cards || []) {
      if (!card || card.closed) continue;
      learn(card.cover?.color, listKeys.get(card.idList));
    }
    return {people, listKeys, colorOwners};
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
      const owners = roster.colorOwners?.get(normalize(card.cover?.color));
      if (owners?.size === 1) add([...owners][0]);
    }
    return names;
  }
  function activeCards(cards, terms = DEFAULT_EXCLUSIONS) {
    return (cards || []).filter(c => c && c.id && !c.closed && !excluded(c.name, terms));
  }
  function assigneeOptions(cards, byId = new Map(), terms = DEFAULT_EXCLUSIONS, lists = []) {
    const roster = assigneeRoster(lists, cards);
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
    const roster = assigneeRoster(lists, cards);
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
  return { DEFAULT_EXCLUSIONS, UNASSIGNED, normalize, excluded, sanitizeState, resolveLabel, assigneeRoster, assignees, assigneeOptions, selectCards, formatDue };
});
