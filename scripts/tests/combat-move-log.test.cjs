const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {namedFunction}=require('./helpers/named-function.cjs');
const source=fs.readFileSync('characters/shared.js','utf8');
function ctx(over){let now=1000000;const c=vm.createContext({character:{name:'M',ctype:'mage',x:0,y:0,hp:50,max_hp:100,...over},
 formationMembers:()=>[{name:'P',ctype:'priest',x:100,y:0},{name:'M',ctype:'mage',x:0,y:0}],Date:class extends Date{static now(){return now;}},Math,Object,String,Number});
 vm.runInContext('var combatMoveLog = { since: 0, stats: {}, recent: [] };',c);
 ['recordCombatMove','combatMoveReport'].forEach(n=>vm.runInContext(namedFunction(source,n),c));
 c.tick=v=>{now=v;};return c;}
test('Mitschnitt zaehlt Schritte je Regel, Strecke und mittleren Priest-Abstand; Halten zaehlt als Schritt ohne Strecke',()=>{
 const c=ctx();c.recordCombatMove({x:30,y:40},'formation-regrouping','recoverFormationCorner');c.recordCombatMove({x:0,y:60},'formation-regrouping','recoverFormationCorner');
 c.recordCombatMove(null,'hold','settled in formation');
 const r=c.combatMoveReport();assert.equal(JSON.stringify(r.stats['formation-regrouping < recoverFormationCorner']),JSON.stringify({n:2,dist:110,gap:100}));
 assert.equal(JSON.stringify(r.stats['hold < settled in formation']),JSON.stringify({n:1,dist:0,gap:100}));
 assert.equal(r.recent.length,3);assert.equal(r.recent[0].hp,50);assert.equal(r.recent[0].gap,100);
});
test('Mitschnitt: Fenster laeuft nach 15 min ab, Liste ist begrenzt und stoert nie (kein Priest, kaputte Eingabe)',()=>{
 const c=ctx();for(let i=0;i<40;i++)c.recordCombatMove({x:i,y:0},'m'+i,'f');
 const r=c.combatMoveReport();assert.ok(Object.keys(r.stats).length<=40);assert.ok(r.recent.length<=12);
 c.tick(1000000+901000);c.recordCombatMove({x:1,y:1},'neu','g');assert.equal(JSON.stringify(Object.keys(c.combatMoveReport().stats)),JSON.stringify(['neu < g']));
 c.formationMembers=()=>{throw Error('x');};c.recordCombatMove({x:1,y:1},'ohne','priest');assert.equal(c.combatMoveReport().stats['ohne < priest'].gap,null);
 assert.doesNotThrow(()=>c.recordCombatMove(undefined,undefined,undefined));
});
