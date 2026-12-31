const {test}=require('node:test'),assert=require('node:assert/strict');
const {decide,newMemory}=require('../../tools/eagle/cave-auto-service.ts');
const {createLuckScheduler}=require('../../runtime/coordinator/merchant/luck-scheduler.ts');

// Live 2026-12-24: Neustart der Konsole waehrend eines Cave-Besuchs. Das Gedaechtnis war leer, "held" wurde nie freigegeben,
// die Gruppe stand zwei Tage in der Stadt und der Luck-Auftrag wurde im Halbsekundentakt neu angelegt.
const held=(over={},cave=null)=>({state:{phase:'held',participants:['A'],commands:{},...over},members:[{name:'A',fresh:true,observation:{alive:true,cave}}]});

test('Beendeter Besuch wird auch ohne Gedaechtnis nach 60 s freigegeben',()=>{
 const m=newMemory();
 assert.equal(decide(held(),m,1000).kind,'none');
 assert.equal(decide(held(),m,30000).kind,'none','noch keine 60 s');
 assert.equal(decide(held(),m,62000).kind,'release');
});
test('Keine Freigabe bei wartendem Event oder solange jemand noch im Cave ist',()=>{
 for(const view of [held({pendingEvent:'goobrawl'}),held({},{floor:1,points:[]})]){
  const m=newMemory();decide(view,m,1000);assert.equal(decide(view,m,120000).kind,'none');
 }
});
test('Kein Luck-Auftrag fuer Figuren, die noch dem Dungeon gehoeren',()=>{
 const status=name=>({name,seenAt:100000,level:70,ctype:name==='M'?'merchant':'mage',server:'EU'});
 const state={merchantCharacter:'M',merchantAutomations:{},statuses:{M:status('M'),A:status('A')},merchantCurrent:null,merchantQueue:[],
  dailyDungeons:{phase:'held',participants:['A']}};
 const luck=createLuckScheduler(state,{now:()=>100000,nextCommand:()=>1,names:()=>['A'],strong:()=>false,remaining:()=>0,lead:()=>60000,persist(){},dispatch(){},log(){}});
 luck.schedule();assert.equal(state.merchantQueue.length,0);
 state.dailyDungeons.phase='idle';luck.schedule();assert.equal(state.merchantQueue.length,1);
});
