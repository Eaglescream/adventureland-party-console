const {test}=require('node:test'),assert=require('node:assert/strict');
const {stepChance,decideStep}=require('../../runtime/gear-plan/worth.ts');
const ROW={1:0.97,2:0.94,3:0.92,4:0.64,5:0.5,6:0.32,7:0.232,8:0.14,9:0.06};
const tables=(extra={})=>({upgrades:{0:ROW,1:ROW,2:ROW},compounds:{2:{1:0.8,2:0.6}},
 grades:i=>i==='dagger'?[0,6,10,12]:[0,0,6,7],kind:i=>i==='ring'?'compound':'dagger'===i?'upgrade':null,scrollGold:(k,g)=>k==='compound'?9200000:1600000,...extra});
const near=(a,b)=>assert.ok(Math.abs(a-b)<0.002,a+' vs '+b);
test('Chancen stimmen mit der Server-Vorschau (Sucker Punch +0 -> +1)',()=>{
 const T=tables();near(stepChance(T,'ring',0,null),0.8);near(stepChance(T,'ring',0,'offeringp'),0.9335);near(stepChance(T,'ring',0,'offering'),1);
});
test('ohne Tabelle oder ohne Teil keine Chance',()=>{assert.equal(stepChance(tables(),'nix',0,null),null);assert.equal(stepChance(tables(),'dagger',20,null),null);});
const input=(o={})=>({tables:tables(),item:'dagger',level:7,offeringPrice:id=>({offeringp:5e6,offering:27.4e6,offeringx:242e6})[id],value:l=>({7:20e6,8:60e6})[l]??null,stock:{offeringp:6,offering:4,offeringx:0},budget:100e6,...o});
test('billigste Variante pro Erfolg gewinnt; leerer Vorrat faellt weg',()=>{
 const d=decideStep(input());
 assert.ok(d.options.every(o=>o.offering!=='offeringx'));
 assert.equal(d.best.cost,Math.min(...d.options.map(o=>o.cost)));
});
test('billiges Teil: Offering lohnt nicht, teures Teil: schon',()=>{
 assert.equal(decideStep(input({value:l=>({7:30000,8:60000})[l]??null})).offering,null);
 const rich=decideStep(input({value:l=>({7:400e6,8:800e6})[l]??null,budget:1e12}));
 assert.ok(rich.offering);
});
test('Kosten ueber Marktdifferenz oder Budget: Schritt wird abgelehnt',()=>{
 const d=decideStep(input({value:l=>({7:20e6,8:21e6})[l]??null,marketValue:l=>({7:20e6,8:21e6})[l]??null}));
 assert.equal(d.ok,false);assert.match(d.reason,/ueber/);
 assert.equal(decideStep(input({value:()=>null})).ok,false);
});

test('Ohne echten Marktpreis gilt das Budget, nicht der aus Herstellkosten gerechnete Unterschied',()=>{
 const d=decideStep(input({value:l=>({7:20e6,8:21e6})[l]??null}));
 assert.equal(d.limit,100e6);
});

// ---- Sicherheitsklassen (Phase A) ----
const {riskClass,SURE_CHANCE}=require('../../runtime/gear-plan/worth.ts');
test('Risikoklasse folgt dem Wert in Stunden Goldeinnahmen; ohne Goldrate oder Wert bleibt es normal, ein Override gewinnt',()=>{
 const gph=3.8e6;
 assert.equal(riskClass(40e6,gph),'safe');   // ca. 10,5 h
 assert.equal(riskClass(2e6,gph),'cheap');   // unter 1 h
 assert.equal(riskClass(10e6,gph),'normal'); // ca. 2,6 h
 assert.equal(riskClass(40e6,0),'normal');assert.equal(riskClass(null,gph),'normal');
 assert.equal(riskClass(2e6,gph,'safe'),'safe');assert.equal(riskClass(40e6,gph,'cheap'),'cheap');
});
const rich=(o={})=>input({value:l=>({7:400e6,8:800e6})[l]??null,budget:1e12,stock:{offeringp:6,offering:4,offeringx:2},...o});
test('sicher: unter den bezahlbaren Varianten gewinnt die hoechste Chance, normal nimmt die billigste je Erfolg',()=>{
 const normal=decideStep(rich());
 const safe=decideStep(rich({risk:'safe'}));
 assert.equal(normal.offering,'offering');
 assert.equal(safe.offering,'offeringx');
 assert.equal(safe.risk,'safe');assert.ok(safe.best.chance>normal.best.chance);
 assert.equal(safe.sure,false); // +7 -> +8 erreicht auch mit dem besten Offering keine 95 %
 assert.ok(SURE_CHANCE===0.95);
});
test('sicher: ist keine Variante bezahlbar, gilt dieselbe Ablehnung wie bei normal (kein Blankoscheck)',()=>{
 const safe=decideStep(rich({risk:'safe',budget:1e6}));
 assert.equal(safe.ok,false);assert.match(safe.reason,/ueber/);
});
test('sicher ohne Goldrate wird nicht erkannt; mit Goldrate und teurem Teil automatisch',()=>{
 assert.equal(decideStep(rich()).risk,'normal');
 assert.equal(decideStep(rich({goldPerHour:3.8e6})).risk,'safe');
 assert.equal(decideStep(rich({goldPerHour:3.8e6})).offering,'offeringx');
});
test('billig: nie ein Offering, auch wenn es rechnerisch laeuft; sicher meldet sure bei echter 95-%-Chance',()=>{
 assert.equal(decideStep(rich({risk:'cheap'})).offering,null);
 assert.equal(decideStep(rich({risk:'cheap'})).risk,'cheap');
 // Stufe mit 98 % Grundchance: schon ohne Offering sicher, das Flag sure kommt mit
 const easyTables=tables({upgrades:{0:{1:0.98},1:{1:0.98},2:{1:0.98},3:{1:0.98}}});
 const easy=decideStep(input({tables:easyTables,item:'dagger',level:0,value:l=>({0:300e6,1:500e6})[l]??null,budget:1e12,risk:'safe'}));
 assert.ok(easy.best.chance>=SURE_CHANCE);assert.equal(easy.sure,true);assert.equal(easy.risk,'safe');
 const hard=decideStep(rich({risk:'safe'}));assert.equal(hard.sure,false);
});
test('Schwellen und Teil-Override kommen aus den Einstellungen', () => {
  const gph = 3.8e6;
  assert.equal(riskClass(20e6, gph, undefined, { safeHours: 4, cheapHours: 1 }), 'safe');  // 5,3 h >= 4
  assert.equal(riskClass(20e6, gph, undefined, { safeHours: 8, cheapHours: 6 }), 'cheap'); // 5,3 h < 6
  const d = decideStep(rich({ goldPerHour: gph, safeHours: 1000 }));
  assert.equal(d.risk, 'normal');
  assert.equal(decideStep(rich({ goldPerHour: gph, overrides: { dagger: 'safe' } })).risk, 'safe');
  assert.equal(decideStep(rich({ goldPerHour: gph, overrides: { other: 'safe' }, safeHours: 1000 })).risk, 'normal');
});
