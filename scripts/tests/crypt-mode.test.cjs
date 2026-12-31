const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createCryptService}=require('../../tools/eagle/crypt-service.ts');

function world(over={}){
 const fighter=(name,ctype)=>({name,ctype,map:'main',hp:20000,max_hp:20000,max_mp:5000,attack:6000,frequency:1.5,armor:900,resistance:900,range:200,speed:60,items:[],gameParty:['P','M','R'],seenAt:Date.now(),combatStats:{heal:ctype==='priest'?8000:0},conditions:[]});
 const state={leader:'P',merchantCharacter:'S',characters:{P:fighter('P','priest'),M:fighter('M','mage'),R:fighter('R','rogue'),S:{ctype:'merchant',items:[],seenAt:Date.now()}},
  bank:{packs:{items3:[{slot:36,item:{name:'cryptkey',q:50}},{slot:37,item:{name:'cryptkey',q:18}}]}},...over};
 const posts=[];
 global.fetch=async(url,init)=>{const p=new URL(url).pathname;if(init?.method==='POST'){posts.push([p,JSON.parse(init.body)]);return{ok:true,json:async()=>({})};}return{ok:true,json:async()=>state};};
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'crypt-'));
 return {state,posts,dir};
}
async function service(w,settings){
 fs.writeFileSync(path.join(w.dir,'crypt.json'),JSON.stringify({settings:{enabled:true,mobs:['vbat'],maxRuns:3,minHpPercent:20,scout:false,...settings},runsDone:0}));
 const s=createCryptService('.',w.dir,1);await s.tick();return s;
}
const commands=(w)=>w.posts.filter(([p])=>p==='/party-api/command').map(([,b])=>b);

test('Keys nur in der Bank: Haendler holt den kleinsten Stapel',async()=>{
 const w=world();await service(w);
 const c=commands(w);assert.equal(c.length,1);assert.deepEqual([c[0].character,c[0].type,c[0].pack,c[0].slot,c[0].removeAutoBankMark],['S','withdraw','items3',37,true]);
});
test('Haendler hat den Key: Uebergabe an den Priest; Anfrage nicht bei jedem Takt wiederholt',async()=>{
 const w=world();w.state.characters.S.items=[{slot:4,item:{name:'cryptkey',q:18}}];
 const s=await service(w);await s.tick();
 const c=commands(w);assert.equal(c.length,1);assert.deepEqual([c[0].type,c[0].target,c[0].slot],['give','P',4]);
});
test('Kaempfer hat den Key: Lauf startet',async()=>{
 const w=world();w.state.characters.P.items=[{slot:1,item:{name:'cryptkey',q:2}}];await service(w);
 assert.equal(w.posts.filter(([p])=>p==='/party-api/dungeon/crypt').length,1);
});
test('Events, Cave, Rueckweg und Hunt haben Vorrang',async()=>{
 for(const [label,change] of [['Event',w=>w.state.characters.M.activeEventId='goobrawl'],['Cave',w=>w.state.characters.P.dungeon={cave:{run:1}}],['Rueckweg',w=>w.state.eventReturn={phase:'evacuating'}],['Hunt',w=>w.state.monsterHunt={stage:'farming'}]]){
  const w=world();w.state.characters.P.items=[{slot:1,item:{name:'cryptkey',q:2}}];change(w);await service(w);
  assert.equal(w.posts.length,0,label);
 }
});
test('Keine Keys: Fallback Gear farm genau einmal, neue Keys schalten ihn wieder ab',async()=>{
 const w=world({bank:{packs:{}}});const s=await service(w,{fallback:'gear'});await s.tick();
 const gear=()=>w.posts.filter(([p])=>p==='/eagle/gear-plan').map(([,b])=>b.patch.enabled);
 assert.deepEqual(gear(),[true]);
 w.state.characters.P.items=[{slot:1,item:{name:'cryptkey',q:1}}];await s.tick();
 assert.deepEqual(gear(),[true,false]);assert.equal(w.posts.filter(([p])=>p==='/party-api/dungeon/crypt').length,1);
});
test('Fallback Monster und Hunt',async()=>{
 const a=world({bank:{packs:{}}});await service(a,{fallback:'monster',fallbackMonster:'booboo'});
 assert.ok(a.posts.some(([p,b])=>p==='/party-api/navigate-to-monster'&&b.monsterId==='booboo'));
 const b=world({bank:{packs:{}}});await service(b,{fallback:'hunt'});
 assert.ok(b.posts.some(([p,x])=>p==='/party-api/farming-mode'&&x.mode==='hunt'));
});
test('Steht nach einem Neustart schon jemand in der Crypt, holt der Dienst ihn zuerst heraus',async()=>{
 const w=world();w.state.characters.P.items=[{slot:1,item:{name:'cryptkey',q:2}}];w.state.characters.M.map='crypt';
 await service(w);assert.deepEqual(w.posts.map(([p])=>p),['/party-api/town-party']);
});
test('Hunt-Fallback setzt zuerst ein Ausweichmonster (ohne Auswahl: bat), sonst lehnt die Konsole Hunt ab',async()=>{
 const w=world({bank:{packs:{}}});await service(w,{fallback:'hunt'});
 assert.deepEqual(w.posts.map(([p,b])=>[p,b.mode||b.monsterId||b.monsterFocus?.[0]]),[['/party-api/farming-mode','auto'],['/party-api/focus','bat'],['/party-api/navigate-to-monster','bat'],['/party-api/farming-mode','hunt']]);
});
test('Vor dem Lauf wird das Farmziel geloescht (sonst zieht die Konsole die Gruppe aus der Crypt)',async()=>{
 const w=world({monsterFocus:['bat'],partyLocation:{map:'cave'}});w.state.characters.P.items=[{slot:1,item:{name:'cryptkey',q:5}}];
 const s=await service(w);
 assert.deepEqual(w.posts.map(([p,b])=>[p,b.monsterFocus]),[['/party-api/focus',[]]]);
 w.state.monsterFocus=[];w.state.partyLocation=null;await s.tick();
 assert.equal(w.posts.at(-1)[0],'/party-api/dungeon/crypt');
});
test('Zwei Sofort-Abbrueche hintereinander stoppen die Serie (keine Keys verheizen)',async()=>{
 const w=world();w.state.characters.P.items=[{slot:1,item:{name:'cryptkey',q:9}}];
 const s=await service(w,{maxRuns:10});const map=(m)=>{for(const n of ['P','M','R'])w.state.characters[n].map=m;};
 for(let i=0;i<4;i++){map('crypt');await s.tick();map('cave');await s.tick();await s.tick();}
 assert.equal(w.posts.filter(([p])=>p==='/party-api/dungeon/crypt').length,2);
});
