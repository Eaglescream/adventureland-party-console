const test=require('node:test'),assert=require('node:assert/strict');
const {createHuntTravel}=require('../../runtime/coordinator/hunt/travel.ts');

// Live 2026-12-22: das Cave-Release und der Hunt-Konvoi starteten gleichzeitig, der Sammelaufruf lief in "acknowledgement-missing"
// und die Gruppe blieb fuer immer stehen.
function fixture(stage='daisy-sync-travel', over={}){
 let now=100_000; const cancelled=[];
 const state={leader:'A',eventReturn:null,monsterHunterLocation:{map:'main',x:0,y:0},statuses:{A:{map:'main',x:500,y:500,seenAt:now,monsterHunt:{id:'bee',count:10,remainingMs:900000}},B:{map:'main',x:500,y:500,seenAt:now,monsterHunt:{id:'bee',count:10,remainingMs:900000}}},commands:{},
  activeConvoy:{id:'c',purpose:'monster-hunt',phase:'failed',failureCode:'assembly-timeout',failure:'Assembly timed out',failedAt:now-20_000,...over}};
 const hunt={stage,cycleId:'h',convoyId:'c',participants:['A','B'],missions:[{target:'bee',owners:['A']}],currentIndex:0,target:'bee',selectionLeader:'A',owner:'A'};
 state.monsterHunt=hunt;
 const ports={now:()=>now,fresh:()=>Object.values(state.statuses).every(s=>now-s.seenAt<=3000),ownsTravel:()=>false,persist(){},
  cancelConvoy(){cancelled.push(state.activeConvoy.id);state.activeConvoy=null;},cancelHuntConvoy(){}};
 const travel=createHuntTravel(state,ports);
 return {state,hunt,cancelled,step:()=>travel.step(hunt),time(t){now=t;for(const s of Object.values(state.statuses))s.seenAt=t;},get now(){return now;}};
}

test('Fehlgeschlagener Sammelaufruf der Hunt-Reise wird nach 15 s verworfen und neu versucht',()=>{
 for(const stage of ['daisy-sync-travel','mission-travel']){
  const f=fixture(stage);f.step();
  assert.deepEqual(f.cancelled,['c'],stage);assert.equal(f.hunt.convoyId,null);assert.equal(f.hunt.assemblyRetries,1);
 }
});
test('Kein Neuversuch: zu frueh, anderer Fehler, fremder Konvoi, toter oder stummer Teilnehmer, Rueckweg zu Daisy (eigener Retry)',()=>{
 const none=(f,why)=>{try{f.step();}catch{}assert.deepEqual(f.cancelled,[],why);};
 none(fixture('daisy-sync-travel',{failedAt:95_000}),'erst 5 s alt');
 none(fixture('daisy-sync-travel',{failureCode:'geometry-mismatch'}),'anderer Fehler');
 none(fixture('daisy-sync-travel',{id:'x'}),'nicht der Hunt-Konvoi');
 const dead=fixture();dead.state.statuses.B.rip=true;none(dead,'tot');
 const quiet=fixture();quiet.state.statuses.B.seenAt=1;none(quiet,'stumm');
 none(fixture('returning'),'Rueckweg bleibt beim Retry-Knopf');
});
test('Nach 3 Neuversuchen wird gehalten statt endlos wiederholt',()=>{
 const f=fixture();f.hunt.assemblyRetries=3;f.step();
 assert.deepEqual(f.cancelled,[]);assert.match(f.hunt.message,/3 retries/);
});
