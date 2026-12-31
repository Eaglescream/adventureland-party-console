const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createCryptService,countKeys,normalizeCrypt,fighters}=require('../../tools/eagle/crypt-service.ts');
const char=(o)=>Object.assign({ctype:'rogue',max_hp:5600,hp:5600,armor:190,resistance:129,attack:1249,frequency:1.43,map:'main',seenAt:Date.now(),items:[]},o);
function worldState(over){
 const strong=over&&over.strong;const m=strong?6:1;
 return {leader:'EagleHeal',characters:{
  EagleHeal:char({ctype:'priest',max_hp:6194*(strong?4:1),hp:6194*(strong?4:1),armor:371*(strong?3:1),resistance:464*(strong?3:1),attack:542*m,frequency:1.1,gameParty:['EagleHeal','EagleRogue','EagleMage'],items:[{slot:0,item:{name:'cryptkey',q:32}}]}),
  EagleRogue:char({max_hp:5600*(strong?4:1),hp:5600*(strong?4:1),armor:190*(strong?3:1),resistance:129*(strong?3:1),attack:1249*m}),
  EagleMage:char({ctype:'mage',max_hp:5700*(strong?4:1),hp:5700*(strong?4:1),armor:157*(strong?3:1),resistance:310*(strong?3:1),attack:1063*m,frequency:1.13}),
  EagleSell:char({ctype:'merchant'})},bank:{packs:{items0:[{slot:0,item:{name:'cryptkey',q:3}}]}}};
}
async function harness(state){
 const posts=[];const server=http.createServer((req,res)=>{let b='';req.on('data',c=>b+=c);req.on('end',()=>{
  if(req.method==='POST')posts.push([req.url,JSON.parse(b||'{}')]);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/party-api/state'?state:{ok:true}));});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const dir=fs.mkdtempSync(path.join(os.tmpdir(),'crypt-'));
 const svc=createCryptService('.',dir,server.address().port);
 const call=async(body)=>{const req=Object.assign(require('node:stream').Readable.from([JSON.stringify(body||{})]),{method:body?'POST':'GET'});let out='';const res={setHeader(){},end(v){out=v;},statusCode:200};await svc.handle(req,res,'/eagle/crypt');return JSON.parse(out);};
 return {svc,call,posts,close:()=>server.close(),dir};
}
test('Keys werden in Inventar (nach Charakter) und Bank gezaehlt',()=>{
 const k=countKeys(worldState());assert.equal(k.total,32);assert.equal(k.bank,3);assert.deepEqual(k.holders,{EagleHeal:32});
});
test('Einstellungen werden begrenzt und unbekannte Mobs verworfen',()=>{
 const s=normalizeCrypt({enabled:true,mobs:['vbat','nope','a6'],maxRuns:999,minHpPercent:5});
 assert.deepEqual(s.mobs,['vbat','a6']);assert.equal(s.maxRuns,50);assert.equal(s.minHpPercent,20);assert.equal(s.enabled,true);
});
test('Kaempfer kommen aus der Gruppe des Anfuehrers, der Haendler zaehlt nicht',()=>{
 assert.deepEqual(fighters(worldState(),Date.now()).map(f=>f.name).sort(),['EagleHeal','EagleMage','EagleRogue']);
});
test('Mit der aktuellen Gruppe ist vbat rot: Schalter an, aber KEIN Lauf; Meldung nennt den Grund',async()=>{
 const h=await harness(worldState());await h.call({settings:{enabled:true,mobs:['vbat'],maxRuns:3}});await h.svc.tick();
 const v=await h.call();assert.equal(h.posts.filter(p=>p[0]==='/party-api/dungeon/crypt').length,0);assert.match(v.run.message,/Nicht sicher: vbat/);assert.equal(v.selectedSafe,false);assert.equal(v.keys.total,32);h.close();
});
test('Mit starker Gruppe startet ein Lauf mit Mobs, Meidenliste und Key-Traeger; nach der Rueckkehr zaehlt der Lauf',async()=>{
 const st=worldState({strong:true});const h=await harness(st);await h.call({settings:{enabled:true,mobs:['vbat'],maxRuns:1}});await h.svc.tick();
 const start=h.posts.find(p=>p[0]==='/party-api/dungeon/crypt');assert.ok(start,'Lauf gestartet');
 assert.equal(start[1].holder,'EagleHeal');assert.deepEqual(start[1].mobs,['vbat']);assert.ok(start[1].avoid.includes('a6'));assert.ok(!start[1].avoid.includes('vbat'));
 for(const n of ['EagleHeal','EagleRogue','EagleMage'])st.characters[n].map='crypt';
 await h.svc.tick();assert.equal((await h.call()).run.phase,'inside');
 for(const n of ['EagleHeal','EagleRogue','EagleMage'])st.characters[n].map='main';
 await h.svc.tick();const v=await h.call();assert.equal(v.run.phase,'idle');assert.equal(v.run.runsDone,1);
 await h.svc.tick();assert.match((await h.call()).run.message,/Fertig/);assert.equal(h.posts.filter(p=>p[0]==='/party-api/dungeon/crypt').length,1);h.close();
});
test('Ohne Keys beim Kaempfer startet nichts',async()=>{
 const st=worldState({strong:true});st.characters.EagleHeal.items=[];const h=await harness(st);await h.call({settings:{enabled:true,mobs:['vbat']}});await h.svc.tick();
 assert.equal(h.posts.filter(p=>p[0]==='/party-api/dungeon/crypt').length,0);h.close();
});
test('Scout-Lauf startet auch mit roter Auswahl, schickt aber keine Mobs zum Angriff',async()=>{
 const h=await harness(worldState());await h.call({settings:{enabled:true,scout:true,mobs:['a6'],maxRuns:1}});await h.svc.tick();
 const start=h.posts.find(p=>p[0]==='/party-api/dungeon/crypt');assert.ok(start);assert.equal(start[1].scout,true);assert.deepEqual(start[1].mobs,[]);h.close();
});
