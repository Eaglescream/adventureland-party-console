// Compound-Chancen per Server-Abfrage (only_calculate): gleiche Pipeline wie beim Upgrade, aber drei Teile und cscroll.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {namedFunction}=require('./helpers/named-function.cjs');
const {previewCompound}=require('../../runtime/characters/upgrade-preview.ts');
const {createUpgradePreviews}=require('../../runtime/coordinator/merchant/upgrade-preview.ts');
const {previewOptions,unavailablePreview}=require('../../runtime/upgrade-preview.ts');
const source=fs.readFileSync('characters/shared.js','utf8');

function fixture(){
 const ring={name:'suckerpunch',level:0};
 const items=[{...ring},{...ring},{...ring},{name:'cscroll2',q:4},{name:'offeringp',q:2},{name:'offering',q:1},{name:'offeringx',q:1}],calls=[];
 const request={id:'r',executor:'M',session:'s',kind:'compound',slot:0,slots:[0,1,2],item:{...ring},expiresAt:11000};
 const chances={none:0.8,offeringp:0.93,offering:1,offeringx:1};
 const ports={items:()=>items,grade:()=>2,current:()=>true,now:()=>1000,
  preview:async(slots,scroll,offering,calc)=>{calls.push([slots,scroll,offering,calc]);
   const name=offering===null?'none':items[offering].name;return {chance:chances[name],grace_added:0,response:'compound_chance'};}};
 return {items,calls,request,ports};
}
test('alle vier Varianten werden mit only_calculate abgefragt und nichts wird veraendert',async()=>{
 const f=fixture(),before=JSON.stringify(f.items),result=await previewCompound(f.request,f.ports);
 assert.deepEqual(f.calls,[[[0,1,2],3,null,true],[[0,1,2],3,4,true],[[0,1,2],3,5,true],[[0,1,2],3,6,true]]);
 assert.equal(JSON.stringify(f.items),before);
 assert.deepEqual(previewOptions.map(o=>result.options[o].preview.chance),[0.8,0.93,1,1]);
 assert.equal(result.options.offeringp.preview.offering,'offeringp');
 assert.equal(result.options.none.preview.offering,undefined);
 assert.equal(result.options.none.preview.scroll,'cscroll2');
 assert.equal(result.options.none.preview.calculate,true);
});
test('fehlende Rolle oder Offering fuehren nie zu einer Ersatz-Abfrage',async()=>{
 const f=fixture();f.items.splice(4);const result=await previewCompound(f.request,f.ports);
 assert.equal(f.calls.length,1);assert.match(result.options.offeringp.reason,/Offering not/);
 f.items.splice(3);f.calls.length=0;const none=await previewCompound(f.request,f.ports);
 assert.equal(f.calls.length,0);assert.match(none.options.none.reason,/Missing cscroll2/);
});
test('ein Teil, das nicht mehr passt, verwirft die Vorschau',async()=>{
 const f=fixture();f.items[2]={name:'suckerpunch',level:1};
 assert.match((await previewCompound(f.request,f.ports)).options.none.reason,/Items changed/);assert.equal(f.calls.length,0);
 const g=fixture(),run=g.ports.preview;g.ports.preview=async(...a)=>{const r=await run(...a);g.items[1]=null;return r;};
 assert.match((await previewCompound(g.request,g.ports)).options.none.reason,/changed/);assert.equal(g.calls.length,1);
 const dup=fixture();dup.request.slots=[0,0,1];assert.match((await previewCompound(dup.request,dup.ports)).options.none.reason,/Items changed/);
});
test('abgelaufene Anfrage, Serverablehnung und falsche Antworten werden nicht als Chance gezeigt',async()=>{
 const h=fixture();h.ports.now=()=>12000;await previewCompound(h.request,h.ports);assert.equal(h.calls.length,0);
 const f=fixture();f.ports.preview=async()=>{throw {reason:'distance'};};
 assert.match((await previewCompound(f.request,f.ports)).options.none.reason,/near the upgrader/);
 const g=fixture(),run=g.ports.preview;g.ports.preview=async(...a)=>({...await run(...a),scroll:'cscroll0'});
 assert.match((await previewCompound(g.request,g.ports)).options.none.reason,/Mismatched/);
 const n=fixture();n.ports.preview=async()=>({chance:'?'});
 assert.match((await previewCompound(n.request,n.ports)).options.none.reason,/Mismatched/);
});

function coordinator(){
 const ring={name:'suckerpunch',level:0};
 const state={merchantCharacter:'M',merchantCurrent:null,merchantQueue:[],statuses:{M:{seenAt:1000,upgradePreviewSession:'session',upgradePreviewRevision:'0',
  items:[{slot:3,item:ring},{slot:5,item:ring},{slot:9,item:ring},{slot:4,item:{name:'suckerpunch',level:1}}]}}};
 const routes={},service=createUpgradePreviews(state,{persist(){},dispatch(){},stamp:j=>({...j,priority:70})},()=>1000);
 service.install({post:(path,handler)=>routes[path]=handler});
 function send(path,body){const res={statusCode:200,status(code){this.statusCode=code;return this;},json(value){this.value=value;}};routes['/party-api/upgrade-preview'+path]({body},res);return res;}
 return {state,ring,send,body:{character:'M',kind:'compound',slots:[3,5,9],item:ring}};
}
test('Koordinator: Compound-Vorschau braucht drei verschiedene gleiche Teile im Beutel des Haendlers',()=>{
 const f=coordinator();
 assert.equal(f.send('',f.body).value.status,'idle');
 assert.equal(f.send('',{...f.body,slots:[3,5]}).statusCode,400);
 assert.equal(f.send('',{...f.body,slots:[3,3,5]}).statusCode,400);
 assert.equal(f.send('',{...f.body,slots:[3,5,42]}).statusCode,400);
 assert.equal(f.send('',{...f.body,refresh:true,slots:[3,5,4]}).statusCode,409); // Plan 4 ist ein anderes Teil
 assert.equal(f.send('',{...f.body,equipped:true}).statusCode,400);
});
test('Koordinator: Auftrag traegt die Plaetze, wird dedupliziert und Upgrade-Vorschauen bleiben getrennt',()=>{
 const f=coordinator();
 assert.equal(f.send('',{...f.body,refresh:true}).value.status,'queued');f.send('',{...f.body,refresh:true});
 assert.equal(f.state.merchantQueue.length,1);
 assert.deepEqual(f.state.merchantQueue[0].upgradePreview,{kind:'compound',slots:[3,5,9],slot:3,item:f.ring});
 assert.equal(f.state.merchantQueue[0].priority,70);
 assert.equal(f.send('',{character:'M',slot:3,item:f.ring,refresh:true}).value.status,'queued');
 assert.equal(f.state.merchantQueue.length,2);
});
test('Koordinator: Ergebnis wird gespeichert und mit dem Auftrag abgeglichen',()=>{
 const f=coordinator();f.send('',{...f.body,refresh:true});
 f.state.merchantCurrent={...f.state.merchantQueue.shift(),commandId:7};
 const options=Object.fromEntries(previewOptions.map(o=>[o,{preview:{calculate:true,chance:0.9},observedAt:1}]));
 const payload={character:'M',id:f.state.merchantCurrent.id,commandId:7,session:'session',revision:'0',result:{executor:'M',item:f.ring,options}};
 assert.equal(f.send('/result',{...payload,result:{...payload.result,item:{name:'other',level:0}}}).statusCode,409);
 assert.equal(f.send('/result',payload).statusCode,200);
 f.state.merchantCurrent=null;
 const read=f.send('',f.body).value;
 assert.equal(read.status,'complete');assert.equal(read.result.options.offering.preview.chance,0.9);
});

test('Haendler-Job: Compound-Vorschau ruft compound(i0,i1,i2,scroll,offering,true) und meldet das Ergebnis',async()=>{
 const f=fixture(),calls=[],posts=[];
 const character={name:'M',ctype:'merchant',rip:false,q:{},items:f.items};
 const r=vm.createContext({character,root:{previewPartyCompound:previewCompound,previewPartyUpgrade:null,__merchantActiveJob:{commandId:9},localStorage:{getItem:()=>'0',setItem(){}}},
  parent:{deferreds:{}},coordinatorClockOffset:0,upgradePreviewSession:'s',upgradePreviewActive:false,upgrading:false,
  sameItem:(a,b)=>!!a&&Object.keys(b).every(k=>a[k]===b[k]),item_grade:()=>2,runtimeCurrent:()=>true,
  borrowUpgradePreviewSupplies:async()=>{},previewTravel:async()=>{},restoreUpgradePreviewSupplies:async()=>{},
  compound:async(...a)=>{calls.push(a);return {chance:0.5};},upgrade:async()=>{throw Error('upgrade darf nicht laufen');},
  request:async(path,{body})=>{posts.push([path,body]);return {};}});
 vm.runInContext(namedFunction(source,'merchantUpgradePreview'),r);
 await r.merchantUpgradePreview({id:9,jobId:'job',upgradePreview:{kind:'compound',slots:[0,1,2],slot:0,item:{name:'suckerpunch',level:0}}});
 assert.equal(calls.length,4);assert.deepEqual(calls[0],[0,1,2,3,null,true]);assert.deepEqual(calls[1],[0,1,2,3,4,true]);
 const result=posts.find(p=>p[0]==='/upgrade-preview/result')[1].result;
 assert.equal(result.options.none.preview.chance,0.5);
 assert.ok(posts.some(p=>p[0]==='/merchant/complete'&&/Compound chances/.test(p[1].activity[0].message)));
});
