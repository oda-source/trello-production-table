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
  function assignees(card, byId = new Map()) {
    const names = new Map();
    for (const value of (card.labels || [])) {
      const label = resolveLabel(value, byId);
      const name = String(label.name || '').trim();
      const color = String(label.color || '').toLowerCase();
      if (name && /^(?:green(?:_(?:light|dark))?|(?:light|dark)_green)$/.test(color)) {
        const key = 'name:' + normalize(name);
        if (!names.has(key)) names.set(key, name);
      }
    }
    return names;
  }
  function activeCards(cards, terms = DEFAULT_EXCLUSIONS) {
    return (cards || []).filter(c => c && c.id && !c.closed && !excluded(c.name, terms));
  }
  function assigneeOptions(cards, byId = new Map(), terms = DEFAULT_EXCLUSIONS) {
    const options = new Map();
    let unassigned = 0;
    for (const card of activeCards(cards, terms)) {
      const names = assignees(card, byId);
      if (!names.size) unassigned++;
      for (const [value, name] of names) {
        if (!options.has(value)) options.set(value, {value, name, count: 0});
        options.get(value).count++;
      }
    }
    return {options: [...options.values()].sort((a,b) => collator.compare(a.name,b.name)), unassigned};
  }
  function selectCards(cards, state, terms = DEFAULT_EXCLUSIONS, byId = new Map()) {
    const s = sanitizeState(state);
    const queries = normalize(s.search).split(/\s+/).filter(Boolean);
    const active = activeCards(cards, terms);
    const rows = active.filter(c => {
      if ((s.list && c.idList !== s.list) || !queries.every(q => normalize(c.name).includes(q))) return false;
      if (!s.assignee) return true;
      const names = assignees(c, byId);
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
  return { DEFAULT_EXCLUSIONS, UNASSIGNED, normalize, excluded, sanitizeState, resolveLabel, assignees, assigneeOptions, selectCards, formatDue };
});
