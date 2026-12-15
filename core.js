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
      scrollTop: Number.isFinite(v.scrollTop) ? Math.max(0, v.scrollTop) : 0
    };
  }
  function selectCards(cards, state, terms = DEFAULT_EXCLUSIONS) {
    const s = sanitizeState(state);
    const queries = normalize(s.search).split(/\s+/).filter(Boolean);
    const active = (cards || []).filter(c => c && c.id && !c.closed && !excluded(c.name, terms));
    const rows = active.filter(c => (!s.list || c.idList === s.list) && queries.every(q => normalize(c.name).includes(q)));
    rows.sort((a, b) => (s.order === 'desc' ? -1 : 1) * (collator.compare(a.name || '', b.name || '') || collator.compare(a.id, b.id)));
    return { rows, excludedCount: (cards || []).filter(c => c && !c.closed && excluded(c.name, terms)).length, productionCount: active.length };
  }
  function formatDue(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) return '—';
    return new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  }
  return { DEFAULT_EXCLUSIONS, normalize, excluded, sanitizeState, selectCards, formatDue };
});
