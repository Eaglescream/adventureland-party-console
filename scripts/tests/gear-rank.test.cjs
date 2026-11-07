const test=require('node:test'),assert=require('node:assert/strict');
const {score,rankRows}=require('../../runtime/gear-plan/rank.ts');
test('Kampfwert je Rolle gewichtet',()=>{
 const s={attack:100,frequency:2,hp:1000,armor:50,mp:400};
 assert.equal(score(s,'rogue'),200+20);
 assert.equal(score(s,'priest'),200+40+1);
 assert.equal(score(s,'warrior'),120+100+25);
});
test('Rangfolge nach Zuwachs je Gold, unbekannte ans Ende, stabil',()=>{
 const rows=[{item:'a'},{item:'b'},{item:'c'},{item:'d'}];
 const gain={a:10,b:5,c:null,d:5},cost={a:1000,b:100,c:50,d:100};
 const r=rankRows(rows,x=>gain[x.item],x=>cost[x.item]);
 assert.deepEqual(r.map(x=>x.row.item),['b','d','a','c']);
 assert.equal(rankRows([{item:'z'}],()=>3,()=>0)[0].priority>1e9,true);
});
