const test=require('node:test'),assert=require('node:assert/strict');
const {createEventReturns,MAX_EXIT_CONVOY_FAILURES}=require('../../runtime/coordinator/events/returns.ts');
function setup(){
 const recovery={event:'franky',cycleId:'c1',pending:['A','B'],participants:['A','B'],phase:'evacuating'};
 const state={current:recovery,deferred:{},last:null};
 const calls={town:[],start:0,cancel:0};let convoy=null,n=0;
 const ports={convoy:()=>convoy,cancelConvoy:()=>{calls.cancel++;convoy=null;},persist(){},
  activeNames:()=>['A','B'],statuses:()=>({A:{map:'level2w'},B:{map:'level1'}}),
  startExit:(names)=>{calls.start++;convoy={id:'x'+(++n),purpose:'franky-exit',phase:'assemble',participants:names};return true;},
  town:(name)=>calls.town.push(name),capture:()=>({}),now:()=>1000};
 return {svc:createEventReturns(state,ports),recovery,calls,fail:(code)=>{Object.assign(convoy,{phase:'failed',failureCode:code||'route'});}};
}
test('Exit-Konvoi scheitert wiederholt: ab dem 3. Fehlschlag verlaesst jeder einzeln das Event',()=>{
 const s=setup();assert.equal(s.svc.startFrankyExitConvoy(s.recovery),true);
 for(let i=1;i<MAX_EXIT_CONVOY_FAILURES;i++){s.fail();assert.equal(s.svc.startFrankyExitConvoy(s.recovery),true,'Versuch '+(i+1));}
 assert.equal(s.calls.start,MAX_EXIT_CONVOY_FAILURES);
 s.fail();assert.equal(s.svc.startFrankyExitConvoy(s.recovery),false);
 assert.equal(s.recovery.exitConvoyGaveUp,true);assert.deepEqual(s.calls.town.sort(),['A','B']);
 assert.equal(s.svc.startFrankyExitConvoy(s.recovery),false,'danach kein neuer gemeinsamer Konvoi');assert.equal(s.calls.start,MAX_EXIT_CONVOY_FAILURES);
});
test('owner-lost zaehlt nicht als Fehlschlag des Wegs',()=>{
 const s=setup();s.svc.startFrankyExitConvoy(s.recovery);s.fail('owner-lost');
 assert.equal(s.svc.startFrankyExitConvoy(s.recovery),false);assert.equal(s.recovery.exitConvoyFailures||0,0);
});
