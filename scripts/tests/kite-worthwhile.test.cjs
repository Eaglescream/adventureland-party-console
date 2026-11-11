const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {namedFunction}=require('./helpers/named-function.cjs');
const source=fs.readFileSync('characters/shared.js','utf8');
const dm=(d)=>Math.max(0.05,1-Math.min(100,Math.max(0,d))*0.001);
function ctx({hp=5000,attack=900,mobs=[]}={}){
 const entities={};mobs.forEach((m,i)=>{entities['m'+i]={type:'monster',visible:true,dead:false,target:'Us',mtype:'x',...m};});
 const c=vm.createContext({damage_multiplier:dm,KITE_SAFE_HEALTH:0.6,KITE_LOOKAHEAD_S:3,KITE_SAFE_PROJECTED:0.5,KITE_SAFE_HIT:0.35,
  G:{monsters:{x:{}},classes:{rogue:{damage_type:'physical'}}},character:{name:'Us',ctype:'rogue',hp,max_hp:5000,attack,armor:100,resistance:100},parent:{entities}});
 ['kiteDamageMultiplier','kiteThreat','threatIsLow','kiteWorthwhile'].forEach(n=>vm.runInContext(namedFunction(source,n),c));return c;
}
const strong={hp:100000,attack:3000,frequency:1,armor:0,resistance:0};
test('Mob, den ein Treffer toetet: kein Ausweichen',()=>{
 const m={hp:300,attack:3000,frequency:1,armor:0,resistance:0};assert.equal(ctx({mobs:[m]}).kiteWorthwhile(m),false);
});
test('Schwacher Mob bei guter Gesundheit: kein Ausweichen',()=>{
 const m={hp:100000,attack:40,frequency:1,armor:0,resistance:0};assert.equal(ctx({mobs:[m]}).kiteWorthwhile(m),false);
});
test('Gefaehrlicher Mob: Ausweichen bleibt',()=>{assert.equal(ctx({mobs:[strong]}).kiteWorthwhile(strong),true);});
test('Viele schwache Mobs zusammen koennen gefaehrlich werden',()=>{
 const m={hp:100000,attack:300,frequency:1,armor:0,resistance:0};assert.equal(ctx({mobs:[m,m,m,m,m]}).kiteWorthwhile(m),true);
});
test('Schwacher Mob, aber Figur unter 60 % HP: Ausweichen bleibt',()=>{
 const m={hp:100000,attack:40,frequency:1,armor:0,resistance:0};assert.equal(ctx({hp:2500,mobs:[m]}).kiteWorthwhile(m),true);
});
test('Sieben Bats gleichzeitig: ein tankiger Priest bleibt stehen',()=>{
 const bat={hp:9600,attack:50,frequency:1.6,armor:0,resistance:0};
 const c=ctx({mobs:[bat,bat,bat,bat,bat,bat,bat]});c.character.max_hp=5000;c.character.attack=500;
 assert.equal(c.kiteWorthwhile(bat),false);
});
test('Ein einzelner wuchtiger Treffer (ueber 35 % der aktuellen HP): Ausweichen bleibt',()=>{
 const m={hp:100000,attack:2000,frequency:0.2,armor:0,resistance:0};assert.equal(ctx({mobs:[m]}).kiteWorthwhile(m),true);
});
test('Fehlende Werte: wie bisher ausweichen',()=>{
 const m={hp:100000,attack:NaN,frequency:1,armor:0,resistance:0};assert.equal(ctx({mobs:[m]}).kiteWorthwhile(m),true);
});
test('Ohne damage_multiplier im Spiel rechnet das Fallback (gleiches Ergebnis, nicht immer ausweichen)',()=>{
 const bat={hp:9600,attack:50,frequency:1.6,armor:0,resistance:0};
 const c=ctx({mobs:[bat,bat,bat,bat,bat,bat,bat]});c.character.attack=500;
 vm.runInContext('damage_multiplier=undefined',c);
 assert.equal(c.kiteWorthwhile(bat),false);
 const hard={hp:100000,attack:3000,frequency:1,armor:0,resistance:0};
 const d=ctx({mobs:[hard]});vm.runInContext('damage_multiplier=undefined',d);assert.equal(d.kiteWorthwhile(hard),true);
 assert.ok(Math.abs(c.kiteDamageMultiplier(296)-dm(296))<0.2);
 assert.equal(c.kiteDamageMultiplier(0),1);
});
test('kiteIfNeeded fragt kiteWorthwhile vor dem Kreisen',()=>{
 const body=namedFunction(source,'kiteIfNeeded');assert.match(body,/kiteWorthwhile\(attacker\)/);
 assert.ok(body.indexOf('kiteWorthwhile(attacker)')<body.indexOf('kiteLeashOk(point)'));
});
