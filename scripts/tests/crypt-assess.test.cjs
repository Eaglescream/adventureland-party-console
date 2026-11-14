const {test}=require('node:test'),assert=require('node:assert/strict');
const {assessMob,assessAll,CRYPT_MOBS,multiplier,mobsToAvoid}=require('../../runtime/dungeons/crypt-assess.ts');
const party=[{name:'EagleRogue',ctype:'rogue',hp:5610,armor:190,resistance:129,attack:1249,frequency:1.43},
 {name:'EagleMage',ctype:'mage',hp:5732,armor:157,resistance:310,attack:1063,frequency:1.13},
 {name:'EagleHeal',ctype:'priest',hp:6194,armor:371,resistance:464,attack:542,frequency:1.1}];
const mob=(id)=>CRYPT_MOBS.find(m=>m.id===id);
test('Ruestungswirkung stimmt mit den bekannten Spielwerten ueberein (Priest 296 -> 0,71)',()=>{ assert.ok(Math.abs(multiplier(296)-0.71)<0.02); });
test('vbat ist rot: pro Sekunde zu viel Schaden fuer die Heilung, obwohl ein Treffer nur ~18 % nimmt',()=>{
 const a=assessMob(mob('vbat'),party);assert.equal(a.rating,'red');assert.ok(a.survivalSeconds<a.killSeconds);assert.ok(a.biggestHit<party[0].hp/2);
});
test('a6 ist rot wegen Einzeltreffer-Tod, a1 rot wegen Kampfdauer',()=>{
 assert.match(assessMob(mob('a6'),party).reason,/Ein Treffer toetet/);assert.equal(assessMob(mob('a1'),party).rating,'red');
});
test('Mit einer stark verbesserten Gruppe wird dasselbe Ziel gruen (Bewertung folgt den Live-Werten)',()=>{
 const strong=party.map(f=>({...f,hp:f.hp*4,armor:f.armor*3,resistance:f.resistance*3,attack:f.attack*6}));
 assert.equal(assessMob(mob('vbat'),strong).rating,'green');
});
test('Ohne Kaempfer rot; assessAll liefert jeden Mob; mobsToAvoid nennt nicht gewaehlte wandernde Bosse',()=>{
 assert.equal(assessMob(mob('vbat'),[]).rating,'red');assert.equal(assessAll(party).length,CRYPT_MOBS.length);
 assert.ok(mobsToAvoid(['vbat']).includes('a6'));assert.ok(!mobsToAvoid(['vbat','a6']).includes('a6'));
});
