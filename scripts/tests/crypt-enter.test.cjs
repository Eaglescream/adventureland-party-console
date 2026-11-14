const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {namedFunction}=require('./helpers/named-function.cjs');
const source=fs.readFileSync('characters/shared.js','utf8');
function world(over){
 const calls=[];const character=Object.assign({name:'EagleHeal',map:'cave',x:0,y:0,items:[{name:'cryptkey',q:32}]},over.character||{});
 const c=vm.createContext({character,calls,runtimeCurrent:()=>true,sleep:async()=>{},
  G:{maps:{cave:{doors:[[-192.22,-1308.2,50.35,56.23,'crypt',0,2,'key','cryptkey']],spawns:[[0,0,3],[1877,-1078],[-193.41,-1295.83]]}}},
  smart_move:async(p)=>{calls.push(['move',p.map,Math.round(p.x),Math.round(p.y)]);},
  game_log:()=>{},Date,parent:{party:over.party||{},push_deferred:()=>Promise.resolve(),socket:{emit:(e,d)=>{calls.push(['emit',e,d]);character.map='crypt';character.in='crypt_1';}}}});
 vm.runInContext(namedFunction(source,'cryptRequest'),c);vm.runInContext(namedFunction(source,'cryptEnter'),c);return c;
}
test('Key-Traeger geht an die Tuer (Spawn 2 der cave) und oeffnet die Crypt',async()=>{
 const c=world({});await c.cryptEnter({holder:'EagleHeal'});
 assert.deepEqual(c.calls[0],['move','cave',-193,-1296]);assert.equal(c.calls[1][1],'enter');assert.equal(c.calls[1][2].place,'crypt');assert.equal(c.calls[1][2].name,undefined);
});
test('Ohne Key bricht der Traeger ab, bevor er laeuft',async()=>{
 const c=world({character:{items:[]}});await assert.rejects(()=>c.cryptEnter({holder:'EagleHeal'}),/No cryptkey/);assert.equal(c.calls.length,0);
});
test('Follower tritt der Instanz des Key-Traegers bei (ohne eigenen Key)',async()=>{
 const c=world({character:{name:'EagleMage',items:[]},party:{EagleHeal:{map:'crypt','in':'crypt_77'}}});await c.cryptEnter({holder:'EagleHeal'});
 assert.equal(c.calls[1][2].place,'crypt');assert.equal(c.calls[1][2].name,'crypt_77');
});
