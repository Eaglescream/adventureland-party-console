const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createStuckTracker}=require('../../runtime/party-health-stuck.ts');
const {createStuckService,seenFrom}=require('../../tools/eagle/stuck-service.ts');
const M=60000;
const seen=(name,o)=>Object.assign({name,map:'main',x:0,y:0,moving:false,rip:false,fresh:true,lastAttackAt:0,busy:false},o||{});
function run(t,leader,members,from,to,step){const out=[];for(let now=from;now<=to;now+=step)out.push(...t.observe(members,leader,false,now));return out;}
test('Untaetig, weit vom Anfuehrer und nicht im Kampf: nach 3 min wird das Mitglied genannt (genau einmal je Abkuehlzeit)',()=>{
 const t=createStuckTracker();const ms=[seen('Heal',{map:'main',x:126,y:-413}),seen('Rogue',{map:'spookytown'})];
 const hits=run(t,'Heal',ms,1e6,1e6+10*M,20000);assert.ok(hits.length>=1);assert.equal(hits[0],'Rogue');
 t.acted('Rogue',1e6+3*M);assert.deepEqual(run(t,'Heal',ms,1e6+3*M+1000,1e6+3*M+4*M,20000),[],'Abkuehlzeit 5 min');
});
test('Kein Eingriff vor Ablauf der Idle-Zeit, bei Bewegung, im Kampf, bei Naehe, bei Tod oder fremdem Ablauf',()=>{
 const base=()=>[seen('Heal',{x:500,y:0}),seen('Rogue',{x:0,y:0})];
 let t=createStuckTracker();assert.deepEqual(run(t,'Heal',base(),0,2*M,20000),[],'zu frueh');
 t=createStuckTracker();assert.deepEqual(run(t,'Heal',[seen('Heal',{x:900}),seen('Rogue',{moving:true})],0,10*M,20000),[],'bewegt sich');
 t=createStuckTracker();assert.deepEqual(run(t,'Heal',[seen('Heal',{x:900}),seen('Rogue',{lastAttackAt:9*M})],0,10*M,20000),[],'kaempft gerade');
 t=createStuckTracker();assert.ok(run(t,'Heal',[seen('Heal',{x:900}),seen('Rogue',{lastAttackAt:2*M})],0,10*M,20000).length>0,'Kampf liegt >3 min zurueck');
 t=createStuckTracker();assert.deepEqual(run(t,'Heal',[seen('Heal',{x:300}),seen('Rogue')],0,10*M,20000),[],'unter 600 Einheiten');
 t=createStuckTracker();assert.deepEqual(run(t,'Heal',[seen('Heal',{x:900}),seen('Rogue',{rip:true})],0,10*M,20000),[],'tot');
 t=createStuckTracker();assert.deepEqual(run(t,'Heal',[seen('Heal',{x:900}),seen('Rogue',{busy:true})],0,10*M,20000),[],'Dungeon/Event');
 t=createStuckTracker();const m=[seen('Heal',{x:900}),seen('Rogue')];let out=[];for(let now=0;now<=10*M;now+=20000)out.push(...t.observe(m,'Heal',true,now));assert.deepEqual(out,[],'pausiert');
});
test('Maximal drei Eingriffe pro Stunde je Mitglied',()=>{
 const t=createStuckTracker({cooldownMs:1000});const ms=[seen('Heal',{x:900}),seen('Rogue')];let n=0;
 for(let now=0;now<=30*M;now+=20000){const h=t.observe(ms,'Heal',false,now);if(h.length){n++;t.acted('Rogue',now);}}
 assert.equal(n,3);
});
function state(over){const now=Date.now();return Object.assign({leader:'EagleHeal',characters:{
 EagleHeal:{ctype:'priest',map:'main',x:126,y:-413,seenAt:now,gameParty:['EagleHeal','EagleRogue','EagleMage']},
 EagleRogue:{ctype:'rogue',map:'spookytown',x:0,y:0,seenAt:now},EagleMage:{ctype:'mage',map:'main',x:130,y:-410,seenAt:now},EagleSell:{ctype:'merchant',map:'main',x:0,y:0,seenAt:now}}},over||{});}
test('seenFrom: nur die Gruppe des Anfuehrers ohne Haendler; Pausengruende',()=>{
 assert.deepEqual(seenFrom(state(),Date.now()).members.map(m=>m.name),['EagleHeal','EagleRogue','EagleMage']);
 assert.equal(seenFrom(state({eventReturn:{phase:'x'}}),Date.now()).paused,'');assert.equal(seenFrom(state({eventReturn:{phase:'x'}}),Date.now()).idleMs,600000);assert.equal(seenFrom(state({farmingPolicy:'scatter'}),Date.now()).paused,'Scatter-Modus');
});
test('Dienst schickt return-leader fuer den haengenden Kaempfer (derselbe Befehl wie der Knopf)',async()=>{
 const posts=[];const st=state();const server=http.createServer((req,res)=>{let b='';req.on('data',c=>b+=c);req.on('end',()=>{if(req.method==='POST')posts.push([req.url,JSON.parse(b||'{}')]);res.setHeader('Content-Type','application/json');res.end(JSON.stringify(req.url==='/party-api/state'?st:req.url==='/eagle/crypt'?{run:{phase:'idle'}}:{ok:true}));});});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stuck-'));
 const svc=createStuckService('.',dir,server.address().port);
 const realNow=Date.now;let clock=realNow();Date.now=()=>clock;
 try{for(let i=0;i<12;i++){st.characters.EagleHeal.seenAt=clock;st.characters.EagleRogue.seenAt=clock;st.characters.EagleMage.seenAt=clock;await svc.tick();clock+=20000;}}finally{Date.now=realNow;}
 const cmd=posts.filter(p=>p[0]==='/party-api/command');assert.equal(cmd.length,1);assert.deepEqual(cmd[0][1],{type:'return-leader',character:'EagleRogue'});
 server.close();
});
test('seenFrom: die Dungeon-Beobachtung ist bei jedem Charakter da (cave: null = nicht drin) und macht nicht beschaeftigt; echte Cave schon',()=>{
 const idle=state();for(const n of ['EagleHeal','EagleRogue','EagleMage'])idle.characters[n].dungeon={protocol:1,supported:true,cave:null};
 assert.ok(seenFrom(idle,Date.now()).members.every(m=>!m.busy));
 idle.characters.EagleRogue.dungeon.cave={run:'r1'};assert.equal(seenFrom(idle,Date.now()).members.find(m=>m.name==='EagleRogue').busy,true);
});
test('Event-Rueckweg: Nachzuegler wird erst nach 10 min Stillstand nachgeholt, nicht nach 3',()=>{
 const t=createStuckTracker();const ms=[seen('Heal',{x:900}),seen('Rogue')];const IDLE=600000;
 let early=[];for(let now=0;now<=5*M;now+=20000)early.push(...t.observe(ms,'Heal',false,now,IDLE));assert.deepEqual(early,[]);
 let late=[];for(let now=5*M;now<=12*M;now+=20000)late.push(...t.observe(ms,'Heal',false,now,IDLE));assert.ok(late.includes('Rogue'));
});
test('Gruppenstillstand nach Event: erst nach 10 min Ruhe, nicht bei Bewegung/Kampf/Event, max 3 pro Stunde',()=>{
 const {createGroupStallTracker}=require('../../runtime/party-health-stuck.ts');
 const ms=()=>[seen('A'),seen('B')];
 let t=createGroupStallTracker();let hit=[];for(let now=0;now<=12*M;now+=20000)hit.push(t.observe(true,ms(),now));assert.equal(hit[10*3-1],false,'vor 10 min nicht');assert.ok(hit.includes(true),'danach ja');
 t=createGroupStallTracker();assert.ok(![...Array(40).keys()].some(i=>t.observe(false,ms(),i*20000)),'ohne Wartezustand nie');
 t=createGroupStallTracker();assert.ok(![...Array(40).keys()].some(i=>t.observe(true,[seen('A',{moving:true}),seen('B')],i*20000)),'Bewegung');
 t=createGroupStallTracker();assert.ok(![...Array(40).keys()].some(i=>t.observe(true,[seen('A',{busy:true}),seen('B')],i*20000)),'im Event');
 t=createGroupStallTracker();assert.ok(![...Array(40).keys()].some(i=>t.observe(true,[seen('A',{lastAttackAt:i*20000}),seen('B')],i*20000)),'Kampf');
 t=createGroupStallTracker({cooldownMs:1000});let n=0;for(let now=0;now<=55*M;now+=20000){if(t.observe(true,ms(),now)){n++;t.acted(now);}}assert.equal(n,3);
});

test('groupWaiting: Event-Rueckweg, paused-event und haengende Rueckkehr zu Daisy zaehlen; normale Hunt nicht',()=>{
 const {groupWaiting}=require('../../tools/eagle/stuck-service.ts');
 const h=(stage,message)=>({farmingPolicy:'hunt',monsterHunt:{stage,message}});
 assert.equal(groupWaiting(h('returning','Daisy return held; request Retry return to resume: Return route held')),true);
 assert.equal(groupWaiting(h('paused-event','Travel held')),true);
 assert.equal(groupWaiting({farmingPolicy:'hunt',eventReturn:{phase:'evacuating'},monsterHunt:{stage:'farming'}}),true);
 assert.equal(groupWaiting(h('returning','Returning to Daisy')),false);
 assert.equal(groupWaiting(h('farming','Monster Hunt: bee')),false);
 assert.equal(groupWaiting({farmingPolicy:'default',monsterHunt:{stage:'returning',message:'held'}}),false);
});
