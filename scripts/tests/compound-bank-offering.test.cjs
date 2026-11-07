// Bank-Compound-Pfad (upgradeMarked): Offering-Regel muss auch hier gelten.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {namedFunction}=require('./helpers/named-function.cjs');
const source=fs.readFileSync('characters/shared.js','utf8');
function setup(offering){
 const ring={name:'suckerpunch',level:0};
 const items=[{...ring},{...ring},{...ring},{name:'cscroll2',q:1},{name:'offering',q:1}];
 const calls=[],logs=[],seen=[];
 const c=vm.createContext({character:{name:'M',items,slots:{},map:'main',x:0,y:0},G:{items:{suckerpunch:{name:'Sucker Punch',compound:{}},cscroll2:{name:'Rare Compound Scroll',g:1}}},
  upgrading:false,banking:false,stocking:false,game_log:m=>logs.push(m),
  sameItem:(a,b)=>!!a&&!!b&&a.name===b.name&&(a.level||0)===(b.level||0),
  findItem:item=>items.findIndex(i=>i&&i.name===item.name&&(i.level||0)===(item.level||0)),
  findInventoryItemByName:n=>items.findIndex(i=>i&&i.name===n),
  findMarkedItem:null,inventoryQuantity:n=>items.filter(i=>i&&i.name===n).length,partyLocation:null,itemSeller:()=>null,withdrawMerchantCash:async()=>{},buy:async()=>{},smart_move:async()=>{},find_npc:()=>({}),request:async()=>({}),
  item_grade:()=>2,unequip:async()=>{},waitForMarkedItem:async()=>0,
  compound:async(...a)=>{calls.push(a);return {chance:0.9};},
  prepareCompoundOffering:async(cmd,slot,act,forced)=>{seen.push(forced);return offering;},Date,Promise,setTimeout,Number,Math,JSON,Object,Array,String,Error});
 vm.runInContext(namedFunction(source,'findMarkedItem'),c);
 vm.runInContext(namedFunction(source,'upgradeMarked'),c);
 const group={id:'g',items:[0,1,2].map(slot=>({slot,item:ring}))};
 return {c,calls,logs,group,seen};
}
test('Bank-Compound reicht das Offering der Regel an compound() weiter',async()=>{
 const f=setup({offering:'offering'});
 await f.c.upgradeMarked([],[{group:f.group,scroll:'cscroll2'}].map(e=>e.group),[],undefined,{id:1,jobId:'j'});
 assert.ok(f.calls.length>=1,f.logs.join('|'));
 assert.deepEqual(f.calls.at(-1),[0,1,2,3,4]);
});
test('Bank-Compound ohne Regel laeuft wie bisher',async()=>{
 const f=setup(undefined);
 await f.c.upgradeMarked([],[f.group],[],undefined,{id:1,jobId:'j'});
 assert.deepEqual(f.calls.at(-1).slice(0,5),[0,1,2,3,null]);
});
test('Bank-Compound mit fehlendem erforderlichem Offering wird uebersprungen',async()=>{
 const f=setup({waiting:true});
 await f.c.upgradeMarked([],[f.group],[],undefined,{id:1,jobId:'j'});
 assert.equal(f.calls.length,0);
});
test('Offering der Gruppe ("Compound with ...") wird an die Vorbereitung weitergegeben',async()=>{
 const f=setup({offering:'offering'});f.group.offering='offeringp';
 await f.c.upgradeMarked([],[f.group],[],undefined,{id:1,jobId:'j'});
 assert.deepEqual(f.seen,['offeringp']);
});
