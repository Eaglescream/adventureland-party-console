// Compounds nutzen die Offering-Regeln der Upgrades (Primling, Primordial, Primordial X).
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {namedFunction}=require('./helpers/named-function.cjs');
const {availableCraftStock}=require('../../runtime/craft-reservations.ts');
const {resolveUpgradeOffering}=require('../../runtime/upgrade-offerings.ts');
const {beginProduction}=require('../../runtime/coordinator/inventory/production.ts');
const {createOfferingCommands}=require('../../runtime/coordinator/inventory/upgrade-offerings.ts');
const source=fs.readFileSync('characters/shared.js','utf8');

const ring=(level=0)=>({name:'suckerpunch',level});
function runtime({rules=[],carried=0,bank=0,stockReported}={}){
 const compounds=[],visits=[],activity=[];
 const character={name:'M',ctype:'merchant',map:'main',level:1,items:Array(10).fill(null),bank:null};
 character.items[0]=ring();character.items[1]=ring();character.items[2]=ring();character.items[3]={name:'cscroll2',q:5};
 if(carried)character.items[4]={name:'offering',q:carried};
 const r=vm.createContext({character,G:{items:{suckerpunch:{compound:{}},offering:{name:'Primordial Essence'},offeringp:{name:'Primling'}}},
  partyAvailableCraftStock:availableCraftStock,partyResolveUpgradeOffering:resolveUpgradeOffering,
  fingerprint:i=>i&&({...i}),item_grade:()=>2,find_npc:n=>n,smart_move:async m=>{character.map=m;},merchantOperationStage:async()=>{},
  refreshCompoundProtection:async()=>{},freeInventorySlots:()=>10,accessibleBankSortFloors:()=>['bank'],bankPacksOnCurrentFloor:()=>['items0'],
  merchantVisitBank:async()=>{visits.push('bank');character.bank={items0:bank?[{name:'offering',q:bank}]:[]};},
  bankRetrieveConfirmed:async(pack,slot)=>{character.items[4]=character.bank[pack][slot];character.bank[pack][slot]=null;bank=0;},
  request:async()=>({craftProtection:{requirements:[]},upgradeOfferingRules:rules,upgradeOfferingStock:{offering:stockReported??(bank+carried)}}),
  compoundInventorySlots:(c,name,level)=>character.items.map((it,i)=>it&&it.name===name&&(it.level||0)===level?i:-1).filter(i=>i>=0),
  findInventoryItemByName:name=>character.items.findIndex(it=>it&&it.name===name),
  compoundConfirmed:async(a,b,c,scroll,automatic,offering)=>{
   compounds.push({level:character.items[a].level,offering:offering&&offering.offering});
   if(offering&&offering.offering){const o=character.items.findIndex(it=>it&&it.name===offering.offering);if(--character.items[o].q===0)character.items[o]=null;}
   character.items[a]={...character.items[a],level:character.items[a].level+1};character.items[b]=null;character.items[c]=null;
  },
 });
 const names=['findItem','upgradeOfferingCheckpoint','availableOfferingEntries','carriedOffering','carriedOfferingQuantity','upgradeOfferingDemand','retrieveUpgradeOffering','requestUpgradeOfferingSupply','prepareCompoundOffering'];
 vm.runInContext(names.map(n=>namedFunction(source,n)).join('\n'),r);
 vm.runInContext(source.slice(source.indexOf('  async function merchantImprove('),source.indexOf('  function manualImprovementScrollNeeds(')),r);
 return {r,character,compounds,visits,activity,command:{type:'merchant-improve',jobId:'job',autoCompounds:[{name:'suckerpunch',targetTier:1,quantity:1}]}};
}
const rule={id:'sp',name:'suckerpunch',floor:0,ceiling:1,offering:'offering',required:true};

test('Compound nutzt das getragene Offering laut Regel',async()=>{
 const f=runtime({rules:[rule],carried:1});await f.r.merchantImprove(f.command,f.activity);
 assert.deepEqual(f.compounds,[{level:0,offering:'offering'}]);assert.equal(f.character.items[4],null);
});
test('ohne Regel bleibt der Compound wie bisher ohne Offering',async()=>{
 const f=runtime({carried:2});await f.r.merchantImprove(f.command,f.activity);
 assert.deepEqual(f.compounds,[{level:0,offering:undefined}]);assert.equal(f.character.items[4].q,2);
});
test('Regel gilt nur im eingestellten Stufenbereich',async()=>{
 const f=runtime({rules:[{...rule,floor:1,ceiling:2}],carried:1});await f.r.merchantImprove(f.command,f.activity);
 assert.equal(f.compounds[0].offering,undefined);assert.equal(f.character.items[4].q,1);
});
test('erforderliches Offering fehlt: kein Compound, kein Verlust der Ringe',async()=>{
 const f=runtime({rules:[rule]});await f.r.merchantImprove(f.command,f.activity);
 assert.equal(f.compounds.length,0);assert.equal(f.character.items.filter(i=>i&&i.name==='suckerpunch').length,3);
 assert.ok(f.activity.some(a=>/required offering/.test(a.message)));
});
test('optionales Offering fehlt: Compound laeuft ohne',async()=>{
 const f=runtime({rules:[{...rule,required:false}]});await f.r.merchantImprove(f.command,f.activity);
 assert.deepEqual(f.compounds,[{level:0,offering:undefined}]);
});
test('Offering aus der Bank wird geholt, wenn es dort liegt',async()=>{
 const f=runtime({rules:[rule],bank:1});await f.r.merchantImprove(f.command,f.activity);
 assert.deepEqual(f.visits,['bank']);assert.deepEqual(f.compounds,[{level:0,offering:'offering'}]);
});
test('Koordinator: Compound mit Offering muss zur Regel passen',()=>{
 const mk=()=>({merchantCharacter:'M',production:{attempts:{}},autoUpgradeMarks:{},autoCompounds:{},upgradeOfferingRules:[rule]});
 const body=(offering,id)=>({id,item:{name:'suckerpunch',level:0},kind:'compound',offering});
 assert.doesNotThrow(()=>beginProduction(mk(),body('offering','a')));
 assert.doesNotThrow(()=>beginProduction(mk(),body(undefined,'b')));
 assert.throws(()=>beginProduction(mk(),body('offeringp','c')),/rule changed/);
 assert.throws(()=>beginProduction(mk(),body('bogus','d')),/Invalid compound offering/);
});

function observedFixture(withOffering){
 const character={name:'M',ctype:'merchant',items:[ring(),ring(),ring(),{name:'cscroll2',q:5},withOffering?{name:'offering',q:2}:null],q:{}};
 const out={args:null,character};
 out.r=vm.createContext({character,setTimeout,Date,fingerprint:i=>i&&({...i}),verifyMerchantItemMarks:async()=>{},merchantMassBuff:async()=>{},
  findInventoryItemByName:name=>character.items.findIndex(it=>it&&it.name===name),
  compound:async(...a)=>{out.args=a;character.items[0]=ring(1);character.items[1]=null;character.items[2]=null;character.items[3]={name:'cscroll2',q:4};
   if(withOffering)character.items[4]={name:'offering',q:1};return {success:true};}});
 vm.runInContext(namedFunction(source,'observedCompoundConfirmed'),out.r);
 return out;
}
test('observedCompoundConfirmed reicht den Offering-Platz an compound() weiter und wartet auf dessen Verbrauch',async()=>{
 const f=observedFixture(true);
 await f.r.observedCompoundConfirmed(0,1,2,3,{offering:'offering'});
 assert.deepEqual(f.args,[0,1,2,3,4]);
});
test('observedCompoundConfirmed ohne Offering ruft compound() wie bisher auf',async()=>{
 const f=observedFixture(false);
 await f.r.observedCompoundConfirmed(0,1,2,3);
 assert.deepEqual(f.args,[0,1,2,3,undefined]);
});
test('observedCompoundConfirmed bricht ab, wenn das Offering fehlt, statt ohne zu compounden',async()=>{
 const character={name:'M',ctype:'merchant',items:[ring(),ring(),ring(),{name:'cscroll2',q:5}],q:{}};
 let called=false;
 const r=vm.createContext({character,setTimeout,Date,fingerprint:i=>i&&({...i}),verifyMerchantItemMarks:async()=>{},merchantMassBuff:async()=>{},
  findInventoryItemByName:()=>-1,compound:async()=>{called=true;}});
 vm.runInContext(namedFunction(source,'observedCompoundConfirmed'),r);
 await assert.rejects(r.observedCompoundConfirmed(0,1,2,3,{offering:'offering'}),/offering missing/);
 assert.equal(called,false);
});

test('Offering-Regeln lassen sich auch fuer Schmuck (compoundable) anlegen, nicht fuer andere Teile',()=>{
 const state={merchantCharacter:'M',merchantCatalog:{allItems:[
  {id:'suckerpunch',upgradeable:false,compoundable:true,meta:{upgradeable:false,compoundable:true,maxLevel:7}},
  {id:'potion',upgradeable:false,compoundable:false,meta:{maxLevel:7}}]},upgradeOfferingRules:[]};
 const command=createOfferingCommands(state,()=>{});
 const make=(name,extra={})=>({type:'upgrade-offering-rule',rule:{name,floor:0,ceiling:1,offering:'offering',required:true,...extra}});
 assert.equal(command(make('suckerpunch')),null);
 assert.equal(state.upgradeOfferingRules.length,1);
 assert.equal(command(make('suckerpunch',{floor:0,ceiling:8})).status,400); // ueber dem Maximum
 assert.equal(command(make('potion')).status,400);
});
