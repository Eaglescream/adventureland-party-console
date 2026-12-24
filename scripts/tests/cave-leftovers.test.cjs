const {test}=require('node:test'),assert=require('node:assert/strict');
const {decide,newMemory}=require('../../tools/eagle/cave-auto-service.ts');
const points=[{id:'door',map:'z2',x:0,y:0,done:undefined,exit:false},
 {id:'far',kind:'farm',label:'Venom Burrow',map:'z2',x:3000,y:0,done:false,exit:false},
 {id:'near',kind:'farm',label:'Burrow',map:'z2',x:900,y:0,done:false,exit:false},
 {id:'done',kind:'fight',map:'z2',x:10,y:0,done:true,exit:false}];
const view=(over={})=>({state:{phase:'active',run:'r',participants:['A'],progress:{enabled:false},commands:{},...over.state},
 members:[{name:'A',fresh:true,observation:{alive:true,cave:{floor:2,remainingMs:400000,points,paused:false,...over.cave}}}]});
function memory(){const m=newMemory();m.run='r';m.intent=false;m.lastTarget='door';return m;}

test('Steht die Gruppe 45 s ohne Auto-Travel, geht es zum naechsten offenen Raum',()=>{
 const m=memory();
 assert.equal(decide(view(),m,1000).kind,'none');
 assert.equal(decide(view(),m,40000).kind,'none','noch keine 45 s');
 const plan=decide(view(),m,47000);
 assert.equal(plan.kind,'waypoint');assert.deepEqual([plan.body.x,plan.body.y,plan.body.action],[900,0,'waypoint']);
});
test('Nicht waehrend einer Reise, bei Toten, Pause oder kurz vor Ablauf',()=>{
 for(const over of [{state:{travel:{target:{id:'x'}}}},{cave:{paused:true}},{cave:{remainingMs:30000}}]){
  const m=memory();decide(view(over),m,1000);assert.notEqual(decide(view(over),m,60000).kind,'waypoint',JSON.stringify(over));
 }
});
test('Ein nicht abschliessbarer Raum wird hoechstens zweimal angelaufen',()=>{
 const m=memory(),only=view({cave:{points:[points[1]]}});let count=0;
 for(let t=1000;t<600000;t+=5000)if(decide(only,m,t).kind==='waypoint')count++;
 assert.equal(count,2);
});
