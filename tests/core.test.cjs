const assert = require('node:assert/strict');
const {test} = require('node:test');
const P = require('../core.js');
const cards = ['12/2PM外出','12/14休み','12/2-4出張','件名','校了日','hhms→内容確認','4K960AA_A4','2K181AA_A4','4K10AA_A4','4K9AA_A4','表紙_A4','ウラ表紙_A4','挨拶状_A4','QR添付カード','4K100AA_A4'].map((name,i)=>({id:`id${i}`,name,idList:i%2?'a':'b',closed:i===14}));
const rows = s => P.selectCards(cards,s).rows.map(c=>c.name);
test('all six exclusion terms, including compounds',()=>{
  for(const s of ['外出','午前外出','12/14休み','12/2-4出張','件名','校了日','hhms→内容確認']) assert.equal(P.excluded(s),true);
  assert.equal(P.selectCards(cards,{}).excludedCount,6);
});
test('retains non-numbered production cards and QR card',()=>{
  for(const s of ['表紙_A4','ウラ表紙_A4','挨拶状_A4','QR添付カード']) assert.ok(rows({}).includes(s));
});
test('closed card excluded; natural ascending and descending',()=>{
  assert.ok(!rows({}).includes('4K100AA_A4'));
  assert.deepEqual(rows({}).filter(n=>/^\d/.test(n)),['2K181AA_A4','4K9AA_A4','4K10AA_A4','4K960AA_A4']);
  assert.deepEqual(rows({order:'desc'}),rows({}).reverse());
});
test('search normalization, case and fullwidth',()=>{
  assert.deepEqual(rows({search:'４ｋ９６０ａａ'}),['4K960AA_A4']);
  assert.deepEqual(rows({search:'4K9 A4'}),['4K9AA_A4','4K960AA_A4']);
});
test('list filter and no input mutation',()=>{
  const before=JSON.stringify(cards);
  assert.ok(P.selectCards(cards,{list:'a'}).rows.every(c=>c.idList==='a'));
  assert.equal(JSON.stringify(cards),before);
});
test('view state roundtrip, invalid values and date',()=>{
  const s={order:'desc',search:'4K',list:'a',scrollTop:420};
  assert.deepEqual(P.sanitizeState(JSON.parse(JSON.stringify(s))),s);
  assert.deepEqual(P.sanitizeState({order:'bad',scrollTop:-8,search:null}),{order:'asc',search:'',list:'',scrollTop:0});
  assert.equal(P.formatDue('bad'),'—');
});
