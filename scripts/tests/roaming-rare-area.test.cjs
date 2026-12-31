const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {namedFunction}=require('./helpers/named-function.cjs');
const source=fs.readFileSync('characters/shared.js','utf8');
function ctx(location){
 const c=vm.createContext({ROAMING_RARE_RESPAWN_S:300,monsterSearchRadius:200,partyLocation:location,
  G:{monsters:{mvampire:{respawn:1080},bat:{respawn:12}}},
  root:{partyFarmingZones:{contains:(loc,t,margin,radius)=>(!t.map||t.map===loc.map)&&Math.hypot(t.x-loc.x,t.y-loc.y)<=radius+margin}}});
 vm.runInContext(namedFunction(source,'roamingRareTarget'),c);vm.runInContext(namedFunction(source,'inFarmArea'),c);return c;
}
const loc={map:'cave',x:1244,y:-22,monsterIds:['mvampire','bat']};
const mon=(mtype,x,y,extra={})=>({type:'monster',mtype,map:'cave',x,y,...extra});
test('Streuner-Rare ausserhalb des Radius zaehlt als im Bereich',()=>{
 assert.equal(ctx(loc).inFarmArea(mon('mvampire',1088,-416)),true);
});
test('Normales Spot-Monster weit draussen bleibt draussen (Radius gilt weiter)',()=>{
 assert.equal(ctx(loc).inFarmArea(mon('bat',1088,-416)),false);
 assert.equal(ctx(loc).inFarmArea(mon('bat',1250,-20)),true);
});
test('Rare, das nicht zu den gewaehlten Monstern gehoert, bekommt keine Ausnahme',()=>{
 assert.equal(ctx({...loc,monsterIds:['bat']}).inFarmArea(mon('mvampire',1088,-416)),false);
});
test('Rare auf anderer Karte oder in anderer Instanz bekommt keine Ausnahme',()=>{
 assert.equal(ctx(loc).inFarmArea(mon('mvampire',1244,-22,{map:'main'})),false);
 assert.equal(ctx({...loc,in:'crypt'}).inFarmArea(mon('mvampire',1244,-22,{in:'cave'})),false);
});
test('Charakter (kein Monster) bekommt nie die Ausnahme; ohne Monsterliste gilt der Radius',()=>{
 assert.equal(ctx(loc).roamingRareTarget({type:'character',mtype:'mvampire',map:'cave',x:0,y:0},loc),false);
 assert.equal(ctx({map:'cave',x:1244,y:-22}).inFarmArea(mon('mvampire',1088,-416)),false);
});
