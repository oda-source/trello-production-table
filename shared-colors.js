/* Board-local shared cache. Contains only card IDs, cover color codes and time.
 * Never copy REST keys, tokens, member identities, card titles or labels here. */
(function(root,factory){
  const api=factory();
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.ProductionSharedColors=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const KEY='productionTableColorsV1';
  const MIN_WRITE_MS=5*60*1000;
  const STALE_MS=15*60*1000;
  const COLORS=Object.freeze(['','pink','yellow','lime','blue','black','orange','red','purple','sky','green']);
  const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9]{8,64}$/.test(id);
  function activeIds(cards) {
    return new Set((cards||[]).filter(c=>c&&!c.closed&&validId(c.id)).map(c=>c.id));
  }
  function build(boardId,cards,remote,coverColor,now=Date.now()){
    if(!validId(boardId)||!Number.isSafeInteger(now)||now<=0)return null;
    const active=activeIds(cards);
    // Do not replace the last complete snapshot with a partial REST response.
    if((cards||[]).some(c=>c&&!c.closed&&!validId(c.id)))return null;
    const byId=new Map((remote||[]).filter(c=>c&&active.has(c.id)&&Object.prototype.hasOwnProperty.call(c,'cover')).map(c=>[c.id,c]));
    if(byId.size!==active.size)return null;
    const rows=[...active].sort().map(id=>{
      const code=COLORS.indexOf(coverColor(byId.get(id)));
      return id+':'+(code>=0?code:0).toString(36);
    }).join(',');
    return {v:1,board:boardId,at:now,rows};
  }
  function read(raw,boardId,now=Date.now()){
    if(!raw||raw.v!==1||!validId(boardId)||raw.board!==boardId||
       !Number.isSafeInteger(raw.at)||raw.at<=0||raw.at>now+5*60*1000||
       typeof raw.rows!=='string'||raw.rows.length>100000)return null;
    const entries=new Map();
    for(const row of raw.rows?raw.rows.split(','):[]){
      const parts=row.split(':');
      if(parts.length!==2||!validId(parts[0])||!/^[0-9a]$/.test(parts[1])||entries.has(parts[0]))return null;
      entries.set(parts[0],COLORS[parseInt(parts[1],36)]);
    }
    return {record:{v:1,board:boardId,at:raw.at,rows:raw.rows},entries};
  }
  function shouldWrite(next,current){
    if(!next)return false;
    if(!current)return true;
    if(current.at>next.at)return false;
    return next.rows!==current.rows||next.at-current.at>=MIN_WRITE_MS;
  }
  function apply(cards,shared,restKnown,coverColor){
    const known=new Set(restKnown||[]);
    let coverage=0,added=0;
    const rows=(cards||[]).map(c=>{
      if(!c||c.closed||!shared?.entries.has(c.id))return c;
      coverage++;
      if(known.has(c.id)||coverColor(c))return c;
      // A stored no-color entry is intentional; never restore an obsolete
      // color from a previous import just because the current cover is empty.
      known.add(c.id);
      const color=shared.entries.get(c.id);
      if(!color)return c;
      added++;
      return {...c,cover:{...(typeof c.cover==='object'&&c.cover?c.cover:{}),color}};
    });
    return {cards:rows,known,coverage,added};
  }
  return {KEY,MIN_WRITE_MS,STALE_MS,build,read,shouldWrite,apply};
});
