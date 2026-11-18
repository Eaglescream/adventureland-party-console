const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {namedFunction}=require('./helpers/named-function.cjs');
const source=fs.readFileSync('characters/shared.js','utf8');
const FN=['eventGroupLogic','leashEventTargets','kiteDamageMultiplier','kiteThreat','threatIsLow','anchorPoint','tankAnchorMove'];
function ctx({dt,joined=null,eventTypes=[],huntTarget,hp=5000,mobs=[],location,character={},cave=false,rare=false,reachable=true,now=100000,dangerAt=0}={}){
 const entities={};mobs.forEach((m,i)=>{entities['m'+i]={type:'monster',visible:true,dead:false,mtype:'bat',x:1200,y:0,...m};});
 const calls={moves:[],holds:0};
 const c=vm.createContext({
  KITE_SAFE_HEALTH:0.6,KITE_LOOKAHEAD_S:3,KITE_SAFE_PROJECTED:0.5,KITE_SAFE_HIT:0.35,
  G:{monsters:{snake:{attack:50,frequency:1.6,damage_type:'physical'},bat:{attack:50,frequency:1.6,damage_type:'physical'},hard:{attack:3000,frequency:1,damage_type:'physical'}}},
  character:{name:'Heal',ctype:'priest',hp,max_hp:5000,armor:296,resistance:401,x:1000,y:-300,map:'cave',cave,...character},
  parent:{entities},partyLocation:location===undefined?{map:'cave',x:1244,y:-22,monsterIds:['bat']}:location,
  huntCombatTarget:huntTarget,eventTargetTypes:eventTypes,farmingMode:'default',joinedEvent:joined,eventTraveling:false,monsterFocus:['bat'],kiteState:{targetId:'x'},
  root:{partyFarmingZones:{bounds:()=>[1068,-123,1420,78]},partyCombatPosition:{}},
  dungeonTargetAllowed:dt,
  roamingRareTarget:()=>rare,inFarmArea:()=>true,can_move_to:()=>reachable,
  sendCombatMove:(t,d,m)=>{calls.moves.push({d,m});c.root.partyCombatPosition={mode:m};return true;},
  holdFormation:()=>{calls.holds++;c.root.partyCombatPosition={mode:'formation-hold'};return true;},
  Date:class extends Date{static now(){return now;}}});
 FN.forEach(n=>vm.runInContext(namedFunction(source,n),c));
 vm.runInContext('var EVENT_OWN_LOGIC={abtesting:1,goobrawl:1,mrgreen:1,mrpumpkin:1,horseman:1,franky:1};var ANCHOR_RADIUS=30,ANCHOR_SHIFT=70,ANCHOR_REFRESH_MS=4000,ANCHOR_MARGIN=40,ANCHOR_REACH=450,TANK_CALM_MS=2000;var anchorState={x:null,y:null,at:0,dangerAt:'+dangerAt+'};',c);
 c.calls=calls;return c;
}
const bat=(x,y,extra={})=>({mtype:'bat',x,y,target:'Heal',...extra});
const ref={id:'r',mtype:'bat',x:1200,y:0};

test('Sammelpunkt: Schwerpunkt, auf den Bereich (mit Rand) begrenzt',()=>{
 const c=ctx();
 const a=c.anchorPoint([{x:1200,y:0},{x:1300,y:20}],[1068,-123,1420,78],null,1000,null);
 assert.equal(a.x,1250);assert.equal(a.y,10);
 const o=c.anchorPoint([{x:5000,y:5000}],[1068,-123,1420,78],null,1000,null);
 assert.equal(o.x,1380);assert.equal(o.y,38);
});
test('Sammelpunkt: Traegheit, kleine Verschiebung und kurze Zeit aendern nichts',()=>{
 const c=ctx(),prev={x:1250,y:10,at:1000};
 assert.deepEqual(c.anchorPoint([{x:1280,y:10}],null,prev,9000,null),prev);
 assert.deepEqual(c.anchorPoint([{x:1400,y:10}],null,prev,2000,null),prev);
 const moved=c.anchorPoint([{x:1400,y:10}],null,prev,9000,null);assert.equal(moved.x,1400);assert.equal(moved.at,9000);
});
test('Sammelpunkt: ohne Mobs bleibt der alte, sonst der Bereichsmittelpunkt',()=>{
 const c=ctx();assert.deepEqual(c.anchorPoint([],null,{x:1,y:2,at:3},9,null),{x:1,y:2,at:3});
 assert.deepEqual(c.anchorPoint([],null,null,9,{x:5,y:6,at:9}),{x:5,y:6,at:9});
});
test('Tank-Modus: weit vom Sammelpunkt entfernt, laeuft hin (mit Mobs im Bereich)',()=>{
 const c=ctx({mobs:[bat(1200,0),bat(1220,20),bat(1180,-20)]});
 assert.equal(c.tankAnchorMove(ref),true);
 assert.equal(c.calls.moves.length,1);assert.equal(c.calls.moves[0].m,'anchor-move');
 assert.ok(Math.abs(c.calls.moves[0].d.x-1200)<1&&Math.abs(c.calls.moves[0].d.y)<1);
});
test('Tank-Modus: am Sammelpunkt steht er still und weicht nicht aus',()=>{
 const c=ctx({mobs:[bat(1200,0,{target:'Heal'}),bat(1210,5,{target:'Heal'})],character:{x:1200,y:0}});
 assert.equal(c.tankAnchorMove(ref),true);
 assert.equal(c.calls.holds,1);assert.equal(c.calls.moves.length,0);assert.equal(c.kiteState.targetId,null);
 assert.equal(c.root.partyCombatPosition.mode,'anchor-hold');
});
test('Sieben Bats auf dem Priest: er bleibt am Sammelpunkt',()=>{
 const mobs=Array.from({length:7},(_,i)=>bat(1195+i,0,{target:'Heal'}));
 const c=ctx({mobs,character:{x:1198,y:0}});assert.equal(c.tankAnchorMove(ref),true);assert.equal(c.calls.holds,1);
});
test('Gefahr: harter Mob, wenig HP oder wuchtiger Treffer geben den Tank-Modus auf (bisheriges Verhalten)',()=>{
 const hard=bat(1200,0,{mtype:'hard',target:'Heal'});
 assert.equal(ctx({mobs:[hard],character:{x:1200,y:0}}).tankAnchorMove(ref),false);
 assert.equal(ctx({hp:2500,mobs:[bat(1200,0)],character:{x:1200,y:0}}).tankAnchorMove(ref),false);
});
test('Nach Gefahr erst nach TANK_CALM_MS wieder Tank-Modus (kein Flackern)',()=>{
 const c=ctx({mobs:[bat(1200,0)],character:{x:1200,y:0},now:100000,dangerAt:99000});
 assert.equal(c.tankAnchorMove(ref),false);
 const d=ctx({mobs:[bat(1200,0)],character:{x:1200,y:0},now:100000,dangerAt:97000});
 assert.equal(d.tankAnchorMove(ref),true);
});
test('Keine Ausnahme-Faelle: Rare, Dungeon, Nicht-Priest, ohne Bereich, unerreichbarer Punkt',()=>{
 const mobs=[bat(1200,0)];
 assert.equal(ctx({mobs,rare:true}).tankAnchorMove(ref),false);
 assert.equal(ctx({mobs,cave:true}).tankAnchorMove(ref),false);
 assert.equal(ctx({mobs,character:{ctype:'mage'}}).tankAnchorMove(ref),false);
 assert.equal(ctx({mobs,location:null}).tankAnchorMove(ref),false);
 const u=ctx({mobs,reachable:false});assert.equal(u.tankAnchorMove(ref),false);assert.equal(u.calls.moves.length,0);
});
test('Der Formations-Loeser fragt den Tank-Modus nur fuer den Priest und vor der Ziel-Umstellung',()=>{
 const body=namedFunction(source,'solveFormationMove');
 assert.match(body,/if \(selfPriest && tankAnchorMove\(reference\)\) return true;/);
 assert.ok(body.indexOf('tankAnchorMove(reference)')<body.indexOf('resetCombatMovement()'));
 assert.ok(body.indexOf('if (!reference) return false;')<body.indexOf('tankAnchorMove(reference)'));
});

test('Hunt: ohne Farm-Bereich und mit verstreuten Zielen sammelt der Priest sie am Schwerpunkt (Massenpull)',()=>{
 const mobs=[{mtype:'snake',x:1500,y:100,target:'Heal'},{mtype:'snake',x:1560,y:140,target:'Heal'},{mtype:'snake',x:1440,y:60,target:'Heal'}];
 const base={mobs,location:null,character:{x:1250,y:-100}};
 const off=ctx({...base});assert.equal(off.tankAnchorMove({id:'r',mtype:'snake',x:1500,y:100}),false,'ohne Hunt: kein Bereich, kein Anker');
 const c=ctx({...base,huntTarget:'snake'});assert.equal(c.tankAnchorMove({id:'r',mtype:'snake',x:1500,y:100}),true);
 assert.equal(c.calls.moves.length,1);assert.equal(Math.round(c.calls.moves[0].d.x),1500);assert.equal(Math.round(c.calls.moves[0].d.y),100);
});
test('Hunt: Mobs anderer Art und ausserhalb der Reichweite zaehlen nicht in den Schwerpunkt',()=>{
 const mobs=[{mtype:'snake',x:1300,y:0,target:'Heal'},{mtype:'bat',x:3000,y:0},{mtype:'snake',x:9000,y:0}];
 const c=ctx({mobs,location:{map:'cave',x:0,y:0},huntTarget:'snake',character:{x:1000,y:-300}});
 assert.equal(c.tankAnchorMove({id:'r',mtype:'snake',x:1300,y:0}),true);assert.equal(Math.round(c.calls.moves[0].d.x),1300);
});
test('Hunt: gefaehrliche Mobs (threatIsLow false) werden nicht massengezogen',()=>{
 const c=ctx({mobs:[{mtype:'hard',x:1300,y:0,target:'Heal'}],huntTarget:'hard',location:null,character:{x:1000,y:-300}});
 assert.equal(c.tankAnchorMove({id:'r',mtype:'hard',x:1300,y:0}),false);
});

test('Event: Priest sammelt Event-Ziele am Schwerpunkt, aber nur bei Events ohne eigene Kampflogik',()=>{
 const mobs=[{mtype:'bat',x:1500,y:100,target:'Heal'},{mtype:'bat',x:1560,y:140,target:'Heal'},{mtype:'bat',x:1440,y:60,target:'Heal'}];
 const base={mobs,location:null,character:{x:1250,y:-100},eventTypes:['bat']};
 const c=ctx({...base,joined:'witchcipher'});assert.equal(c.tankAnchorMove({id:'r',mtype:'bat',x:1500,y:100}),true);assert.equal(c.calls.moves.length,1);
 for(const own of ['goobrawl','franky','mrgreen','horseman','abtesting']){
  const o=ctx({...base,joined:own});assert.equal(o.tankAnchorMove({id:'r',mtype:'bat',x:1500,y:100}),false,own);}
 const wrong=ctx({...base,joined:'witchcipher',eventTypes:['snake']});assert.equal(wrong.tankAnchorMove({id:'r',mtype:'bat',x:1500,y:100}),false,'Ziel gehoert nicht zum Event');
});
test('Event-Leine: nur Ziele in 250 um den Priest; ist keins in Reichweite, bleibt die alte Auswahl',()=>{
 const c=ctx();const ts=[{id:'a',x:100,y:0},{id:'b',x:600,y:0},{id:'c',x:200,y:100}];
 assert.deepEqual(c.leashEventTargets(ts,{x:0,y:0},250).map(t=>t.id),['a','c']);
 assert.deepEqual(c.leashEventTargets(ts,{x:5000,y:0},250).map(t=>t.id),['a','b','c']);
 assert.deepEqual(c.leashEventTargets(ts,null,250).map(t=>t.id),['a','b','c']);
});

test('Cave of Many Dreams: Priest sammelt die Cave-Gegner am Schwerpunkt; nicht bei offener Begegnung, nicht ohne Cave-Ziel',()=>{
 const allow=(e)=>!!e&&e.type==='monster'&&e.cave&&e.cave.side==='enemy';
 const enemy=(x,y)=>({mtype:'bat',x,y,target:'Heal',cave:{side:'enemy'}});
 const mobs=[enemy(1200,-250),enemy(1300,-250)],cref={id:'r',type:'monster',mtype:'bat',x:1200,y:-250,cave:{side:'enemy'}};
 const c=ctx({mobs,dt:allow,cave:{paused:false},location:null});
 assert.equal(c.tankAnchorMove(cref),true);assert.equal(c.calls.moves.length,1);assert.equal(c.calls.moves[0].m,'anchor-move');
 assert.ok(Math.abs(c.calls.moves[0].d.x-1250)<1);
 assert.equal(ctx({mobs,dt:allow,cave:{paused:true},location:null}).tankAnchorMove(cref),false);
 assert.equal(ctx({mobs,dt:()=>false,cave:{paused:false},location:null}).tankAnchorMove(cref),false);
 const ally=[{...enemy(1200,-250),cave:{side:'ally'}},enemy(1400,-250)];
 const a=ctx({mobs:ally,dt:allow,cave:{paused:false},location:null});a.tankAnchorMove(cref);
 assert.ok(Math.abs(a.calls.moves[0].d.x-1400)<1,'Verbuendete zaehlen nicht in den Schwerpunkt');
});
