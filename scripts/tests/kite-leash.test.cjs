const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {namedFunction}=require('./helpers/named-function.cjs');
const source=fs.readFileSync('characters/shared.js','utf8');
function ctx(extra={}){
 const c=vm.createContext({KITE_LEASH:100,partyLocation:{id:'a',map:'m'},character:{map:'m',x:50,y:50},
  root:{partyFarmingZones:{bounds:()=>[0,0,100,100]}},...extra});
 vm.runInContext(namedFunction(source,'kiteLeashOk'),c);return c;
}
test('Kitepunkt innerhalb der Gebietsgrenze plus Leine ist erlaubt, weiter draussen nicht',()=>{
 const c=ctx();
 assert.equal(c.kiteLeashOk({x:50,y:50}),true);assert.equal(c.kiteLeashOk({x:190,y:50}),true);assert.equal(c.kiteLeashOk({x:260,y:50}),false);
});
test('Ein abgedrifteter Charakter darf zurueck zur Grenze, nicht weiter weg',()=>{
 const c=ctx({character:{map:'m',x:400,y:50}});
 assert.equal(c.kiteLeashOk({x:360,y:50}),true);assert.equal(c.kiteLeashOk({x:430,y:50}),false);
});
test('ohne Gebiet, auf anderer Karte oder bei Fehler gilt keine Leine',()=>{
 assert.equal(ctx({partyLocation:null}).kiteLeashOk({x:9999,y:0}),true);
 assert.equal(ctx({partyLocation:{id:'a',map:'x'}}).kiteLeashOk({x:9999,y:0}),true);
 assert.equal(ctx({root:{partyFarmingZones:{bounds(){throw Error('x');}}}}).kiteLeashOk({x:9999,y:0}),true);
});
test('kiteIfNeeded prueft beide Bewegungswege gegen die Leine',()=>{
 const body=namedFunction(source,'kiteIfNeeded');
 assert.match(body,/kiteLeashOk\(point\) && eventKitePoint\(point/);assert.match(body,/kiteLeashOk\(outward\) && eventKitePoint/);
});
