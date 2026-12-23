const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {namedFunction}=require('./helpers/named-function.cjs');
const source=fs.readFileSync('characters/shared.js','utf8');
function world(over){
 const calls=[];const character=Object.assign({name:'EagleHeal',map:'cave',x:0,y:0,items:[{name:'cryptkey',q:32}]},over.character||{});
 const c=vm.createContext({character,calls,runtimeCurrent:()=>true,sleep:async()=>{},
  G:{maps:{cave:{doors:[[-192.22,-1308.2,50.35,56.23,'crypt',0,2,'key','cryptkey']],spawns:[[0,0,3],[1877,-1078],[-193.41,-1295.83]]}}},
  smart_move:async(p)=>{calls.push(['move',p.map,Math.round(p.x),Math.round(p.y)]);},
  game_log:()=>{},Date,parent:{party:over.party||{},push_deferred:()=>Promise.resolve(),socket:{emit:(e,d)=>{calls.push(['emit',e,d]);character.map='crypt';character.in='crypt_1';}}}});
 for(const n of ['cryptRequest','cryptEnter','cryptWaitForParty','cryptThreat','cryptTarget','cryptLeave','cryptHunt','cryptWeakestAlly'])vm.runInContext(namedFunction(source,n),c);return c;
}
test('Key-Traeger geht an die Tuer (Spawn 2 der cave) und oeffnet die Crypt',async()=>{
 const c=world({});await c.cryptEnter({holder:'EagleHeal'});
 assert.deepEqual(c.calls[0],['move','cave',-193,-1296]);assert.equal(c.calls[1][1],'enter');assert.equal(c.calls[1][2].place,'crypt');assert.equal(c.calls[1][2].name,undefined);
});
test('Ohne Key bricht der Traeger ab, bevor er laeuft',async()=>{
 const c=world({character:{items:[]}});await assert.rejects(()=>c.cryptEnter({holder:'EagleHeal'}),/No cryptkey/);assert.equal(c.calls.length,0);
});
test('Follower tritt der Instanz des Key-Traegers bei (ohne eigenen Key)',async()=>{
 const party={};const c=world({character:{name:'EagleMage',items:[]},party});c.sleep=async()=>{party.EagleHeal={map:'crypt','in':'crypt_77'};};await c.cryptEnter({holder:'EagleHeal'});
 assert.equal(c.calls[1][2].place,'crypt');assert.equal(c.calls[1][2].name,'crypt_77');
});

function huntWorld(over){
 over=over||{};const calls=[],logs=[];
 const character=Object.assign({name:'EagleRogue',ctype:'rogue',map:'crypt',x:0,y:0,hp:5000,max_hp:5000,range:36,rip:false,items:[]},over.character||{});
 const entities=over.entities||{};
 const c=vm.createContext({character,calls,logs,runtimeCurrent:()=>true,sleep:async()=>{c.ticks++;c.clock+=500;if(c.ticks>over.maxTicks||c.ticks>400)throw new Error('loop did not end');},ticks:0,clock:1000000,
  G:{maps:{cave:{doors:[],spawns:[[0,0,3],[1877,-1078],[-193.41,-1295.83]]},crypt:{spawns:[[0,0]],doors:[[-1.54,105.6,126.56,56.96,'cave',2,0]]}}},distance:(a,b)=>Math.hypot(a.x-b.x,a.y-b.y),
  smart_move:(p)=>{calls.push(['move',Math.round(p.x),Math.round(p.y),p.map]);if(over.pathFails&&p.map==='crypt')return Promise.reject(new Error('Native planner found no route'));character.x=p.x;character.y=p.y;if(p.map==='cave')character.map='cave';return Promise.resolve();},town:async()=>{calls.push(['town']);character.x=0;character.y=0;},
  stop:async()=>{calls.push(['stop']);},
  use_skill:async(s)=>{calls.push(['skill',s]);if(s==='use_town')character.map='main';},respawn:async()=>{},
  can_attack:()=>true,attack:async(t)=>{calls.push(['attack',t.mtype]);if(over.killOnAttack){t.dead=true;}},heal:async(a)=>{calls.push(['heal',a.name]);a.hp=a.max_hp;},
  game_log:(m)=>logs.push(m),Date:{now:()=>c.clock},Object,Math,String,Number,Array,
  parent:{entities,party:over.party||{EagleRogue:{},EagleHeal:{}}}});
 for(const n of ['cryptThreat','cryptTarget','cryptWeakestAlly','cryptLeave','cryptHunt','cryptWaitForParty'])vm.runInContext(namedFunction(source,n),c);
 return c;
}
const vb=(id,x,y,extra)=>Object.assign({type:'monster',mtype:'vbat',x,y,hp:156000,visible:true,dead:false,id},extra||{});
test('Gefahr: wenig HP, Mitglied tot, nicht gewaehlter Boss in 450 Einheiten',()=>{
 let c=huntWorld({character:{hp:2000},entities:{}});assert.equal(c.cryptThreat({minHp:0.5}),'low HP');
 c=huntWorld({entities:{x:{type:'character',name:'EagleHeal',rip:true}}});assert.match(c.cryptThreat({}),/ally down: EagleHeal/);
 c=huntWorld({entities:{b:{type:'monster',mtype:'a6',x:150,y:0,hp:1}}});assert.match(c.cryptThreat({avoid:['a6']}),/boss near: a6/);
 c=huntWorld({entities:{b:{type:'monster',mtype:'a6',x:400,y:0,hp:1}}});assert.equal(c.cryptThreat({avoid:['a6']}),null,'vorbeilaufender Boss ist kein Fluchtgrund');
 c=huntWorld({entities:{b:{type:'monster',mtype:'a6',x:400,y:0,hp:1,target:'EagleHeal'}}});assert.match(c.cryptThreat({avoid:['a6']}),/boss near: a6/,'hat ein Gruppenmitglied im Visier');
 c=huntWorld({entities:{b:{type:'monster',mtype:'a6',x:900,y:0,hp:1}}});assert.equal(c.cryptThreat({avoid:['a6']}),null);
 c=huntWorld({entities:{b:{type:'monster',mtype:'vbat',x:100,y:0,hp:1}}});assert.equal(c.cryptThreat({avoid:['a6']}),null);
});
test('Ziel: naechster gewaehlter Mob, tote und fremde Sorten werden ignoriert',()=>{
 const c=huntWorld({entities:{far:vb('far',500,0),near:vb('near',100,0),dead:vb('dead',10,0,{dead:true}),boss:{type:'monster',mtype:'a2',x:5,y:0,hp:9,visible:true}}});
 assert.equal(c.cryptTarget(['vbat']).id,'near');assert.equal(c.cryptTarget(['a5']),null);
});
test('Scout geht 400 Einheiten vor den Bereich, meldet die Monster und verlaesst die Crypt per Town',async()=>{
 const c=huntWorld({entities:{v1:vb('v1',800,-385)}});await c.cryptHunt({scout:true});
 assert.deepEqual(c.calls[0].slice(0,3),['move',913,-385]);assert.ok(c.logs.some(l=>/Crypt scout: 1 monsters visible: vbat@800,-385/.test(l)));assert.ok(c.calls.some(x=>x[0]==='move'&&x[3]==='cave'));assert.equal(c.character.map,'cave');
});
test('Kampf: greift nur gewaehlte Mobs an und geht bei wenig HP sofort heraus',async()=>{
 const c=huntWorld({entities:{v1:vb('v1',1190,-385),boss:{type:'monster',mtype:'a2',x:1200,y:-385,hp:9,visible:true}},killOnAttack:true,maxTicks:200});
 await c.cryptHunt({mobs:['vbat'],avoid:[],huntSeconds:120});
 assert.ok(c.calls.some(x=>x[0]==='attack'&&x[1]==='vbat'));assert.ok(!c.calls.some(x=>x[0]==='attack'&&x[1]==='a2'));assert.equal(c.character.map,'cave');
 const low=huntWorld({character:{hp:1000},entities:{v1:vb('v1',1190,-385)}});await low.cryptHunt({mobs:['vbat']});
 assert.ok(!low.calls.some(x=>x[0]==='attack'));assert.ok(low.logs.some(l=>/leaving \(low HP\)/.test(l)));
});
test('Priest heilt zuerst das schwaechste Mitglied unter 75 %',async()=>{
 const c=huntWorld({character:{name:'EagleHeal',ctype:'priest',range:197},party:{EagleHeal:{},EagleRogue:{}},
  entities:{EagleRogue:{type:'character',name:'EagleRogue',hp:2000,max_hp:5000,x:1180,y:-385},v1:vb('v1',1190,-385)},killOnAttack:true,maxTicks:200});
 await c.cryptHunt({mobs:['vbat'],huntSeconds:120});assert.equal(c.calls.find(x=>x[0]==='heal')[1],'EagleRogue');
});

test('Austritt: weit vom Ausgang erst Town, dann durch die Tuer; Wegfehler beim Hinweg fuehrt ebenfalls heraus (mit Zielangabe im Log)',async()=>{
 const far=huntWorld({character:{x:1000,y:-300}});await far.cryptLeave('test');
 assert.equal(far.calls[0][0],'town');assert.ok(far.calls.some(x=>x[0]==='move'&&x[3]==='cave'));assert.equal(far.character.map,'cave');
 const bad=huntWorld({pathFails:true,entities:{}});await bad.cryptHunt({scout:true});
 assert.ok(bad.logs.some(l=>/leaving \(path failed to 913,-385 from 0,0: Native planner found no route\)/.test(l)));assert.equal(bad.character.map,'cave');
});

test('Wartet auf die Gruppe: fehlt jemand nach Ablauf, geht der Charakter wieder heraus; sind alle da, laeuft der Kampf an',async()=>{
 const gone=huntWorld({party:{EagleRogue:{map:'crypt'},EagleHeal:{map:'cave'}},entities:{}});
 const missing=await gone.cryptWaitForParty({members:['EagleRogue','EagleHeal','EagleMage']});assert.equal(missing,'EagleHeal,EagleMage');
 const ok=huntWorld({party:{EagleRogue:{map:'crypt'},EagleHeal:{map:'crypt'}},entities:{}});assert.equal(await ok.cryptWaitForParty({members:['EagleRogue','EagleHeal']}),'');
});

test('Ziel: ein Vampireling neben einem nicht gewaehlten Boss wird ausgelassen',()=>{
 const c=huntWorld({entities:{near:vb('near',100,0),far:vb('far',-600,0),b:{type:'monster',mtype:'a6',x:300,y:0,hp:1}}});
 assert.equal(c.cryptTarget(['vbat'],['a6']).id,'far');assert.equal(c.cryptTarget(['vbat']).id,'near');
});
test('Follower ignoriert die veraltete Instanz aus der Gruppenliste und wartet auf die neue',async()=>{
 const party={EagleHeal:{map:'crypt','in':'alt_1'}};
 const c=world({character:{name:'EagleMage',items:[]},party});let n=0;c.sleep=async()=>{if(++n===3)party.EagleHeal={map:'crypt','in':'neu_2'};};
 await c.cryptEnter({holder:'EagleHeal'});
 assert.deepEqual(c.calls.filter(x=>x[0]==='emit').map(x=>x[2].name),['neu_2']);
});
test('Alle drinnen heisst: in derselben Instanz',async()=>{
 const other=huntWorld({character:{'in':'neu'},party:{EagleRogue:{map:'crypt','in':'neu'},EagleHeal:{map:'crypt','in':'alt'}},entities:{}});
 assert.equal(await other.cryptWaitForParty({members:['EagleRogue','EagleHeal']}),'EagleHeal');
});
