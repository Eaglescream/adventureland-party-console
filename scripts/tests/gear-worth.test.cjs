const {test}=require('node:test'),assert=require('node:assert/strict');
const {stepChance,decideStep}=require('../../runtime/gear-plan/worth.ts');
const tables=(extra={})=>({upgrades:{2:{1:0.97,2:0.94,3:0.92,4:0.64,5:0.5,6:0.32,7:0.232,8:0.14,9:0.06}},compounds:{2:{1:0.8,2:0.6}},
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
