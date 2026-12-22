const test=require('node:test'),assert=require('node:assert/strict');
const {simulate,baseStats}=require('../../runtime/dungeons/crypt-sim.ts');
const {CRYPT_MOBS}=require('../../runtime/dungeons/crypt-assess.ts');
const mob=(id,o={})=>({...CRYPT_MOBS.find(m=>m.id===id),...o});
const f=(name,ctype,o)=>({name,ctype,hp:7000,mp:5000,armor:250,resistance:300,attack:1300,frequency:1.3,mpCost:60,heal:0,range:ctype==='rogue'?36:180,speed:60,crit:0,critDamage:0,lifesteal:0,manasteal:0,apiercing:0,rpiercing:0,evasion:0,reflection:0,courage:2,mcourage:2,...o});
const party=()=>[f('P','priest',{attack:720,heal:720}),f('M','mage'),f('R','rogue',{attack:1280,frequency:1.5,range:36})];
const dummy=(o)=>({id:'x',name:'x',hp:60000,attack:100,frequency:1,damage:'physical',armor:0,resistance:0,range:35,charge:80,count:1,roams:false,xp:0,drops:'',...o});

test('Gleiche Eingabe ergibt exakt dasselbe Ergebnis (keine springende Anzeige)',()=>{
 assert.deepEqual(simulate(mob('vbat'),party()),simulate(mob('vbat'),party()));
});
test('Lifesteal haelt am Leben, was ohne Lifesteal stirbt',()=>{
 const solo=(ls)=>[f('R','rogue',{hp:3000,attack:1500,frequency:1.5,range:36,lifesteal:ls,armor:0})];
 const m=dummy({hp:90000,attack:900});
 assert.ok(simulate(m,solo(0)).deathRate>0.9);
 assert.ok(simulate(m,solo(40)).deathRate<0.1);
});
test('Gegner-Heilung: a5 (66.000 alle 0,8 s) ist mit dieser Gruppe nicht zu toeten',()=>{
 const r=simulate(mob('a5'),party());
 assert.equal(r.winRate,0);assert.equal(r.rating,'red');
});
test('a4 ruft Zapper (1200 reiner Schaden je Sekunde und Zapper): Gruppe stirbt',()=>{
 assert.ok(simulate(mob('a4'),party()).deathRate>0.9);
});
test('Gift halbiert Traenke und senkt Heilung auf ein Viertel; Fluch senkt den Schaden',()=>{
 const m=dummy({hp:200000,attack:700,frequency:1.5});
 const clean=simulate(m,party()),sick=simulate({...m,poisonous:true},party());
 assert.ok(sick.minHpPercent<clean.minHpPercent);
 const cursed=simulate({...m,abilities:{curse_aura:{radius:300,cooldown:4000}}},party());
 assert.ok(cursed.killSeconds>clean.killSeconds);
});
test('Lifesteal, Crit und Durchdringung verkuerzen oder verlaengern nachvollziehbar',()=>{
 const m=dummy({hp:200000,armor:400});
 const plain=simulate(m,party()),crit=simulate(m,party().map(x=>({...x,crit:50}))),pierce=simulate(m,party().map(x=>({...x,apiercing:300,rpiercing:300})));
 assert.ok(crit.killSeconds<plain.killSeconds);assert.ok(pierce.killSeconds<plain.killSeconds);
});
test('Fear, Dark Blessing, Fluch und Tempo-Buffs werden aus den Live-Werten herausgerechnet; Heilstaerke bleibt',()=>{
 const live={ctype:'priest',attack:288,frequency:1.2,armor:370,resistance:478,combatStats:{fear:2,heal:1801},conditions:[]};
 assert.equal(baseStats(live).attack,720);assert.equal(baseStats(live).heal,1801);
 const blessed={ctype:'priest',attack:1171,frequency:2,armor:100,resistance:100,combatStats:{heal:1801},conditions:[{id:'darkblessing'},{id:'energized'}]};
 assert.equal(baseStats(blessed).attack,721);assert.equal(baseStats(blessed).heal,1801);assert.equal(Math.round(baseStats(blessed).frequency*10)/10,1.2);
});
test('Ohne Kaempfer rot mit Klartext',()=>{
 const r=simulate(mob('vbat'),[]);assert.equal(r.rating,'red');assert.match(r.reason,/Keine Kaempfer/);
});
