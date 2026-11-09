const {test}=require('node:test'),assert=require('node:assert/strict');
const {readParty}=require('../../tools/eagle/gear-live.ts');
const snap=(ctype,name,items)=>({ctype,level:60,slots:{},items:items.map((n,i)=>({slot:i,item:{name:n,level:0}}))});
// A snapshot of a character that no longer exists (no roster entry, e.g. a deleted BankBoi) must not count as stock.
test('Snapshots geloeschter Charaktere liefern keinen Bestand',()=>{
 const state={roster:[{name:'R',online:true},{name:'Off',online:false}],characters:{R:snap('rogue','R',['coat'])},
  characterSnapshots:{R:snap('rogue','R',['coat']),Off:snap('mage','Off',['intring']),EagleBank0:snap('merchant','EagleBank0',['dexearring'])},bank:{packs:{}}};
 const stock=readParty(state,{skills:{}}).stock.map(s=>s.where+':'+s.name).sort();
 assert.deepEqual(stock,['Off:intring','R:coat']);
});
test('ohne Roster bleibt das Verhalten unveraendert',()=>{
 const state={characters:{},characterSnapshots:{X:snap('mage','X',['intring'])},bank:{packs:{}}};
 assert.equal(readParty(state,{skills:{}}).stock.length,1);
});
