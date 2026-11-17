const {test}=require('node:test'),assert=require('node:assert/strict');
const {createHuntLifecycle}=require('../../runtime/coordinator/hunt/lifecycle.ts');
const west={map:'cave',x:-190,y:-1176,monsterIds:['mvampire'],id:'west'},east={map:'cave',x:1244,y:-22,monsterIds:['bat','mvampire'],id:'east'};
function make(ret,focus){
 const state={monsterFocus:focus,leader:'L',farmAreaState:{preferredLocation:east},statuses:{},monsterHunt:{returnLocation:ret,returnFocus:JSON.stringify(focus),participants:[]}};
 const lc=createHuntLifecycle(state,{now:()=>1,nextCommand:()=>1,participants:()=>[],cancelConvoy(){},clear(){},prepare(){},persist(){},selectedDestination:()=>({location:west}),authorize(){},start:()=>true});
 return {state,lc};
}
test('Fokus Dracul+Bat: Rueckkehrort nur mit Dracul wird durch den gemeinsamen Spot ersetzt',()=>{
 const {state,lc}=make(west,['mvampire','bat']);
 assert.equal(lc.backupDestination(state.monsterHunt).id,'east');assert.equal(state.monsterHunt.returnLocation.id,'east');
});
test('Deckt der Rueckkehrort alle gewaehlten Monster, bleibt er',()=>{
 const {state,lc}=make(east,['mvampire','bat']);assert.equal(lc.backupDestination(state.monsterHunt).id,'east');
});
test('Ein einzelnes Fokus-Monster aendert nichts am bisherigen Verhalten',()=>{
 const {state,lc}=make(west,['mvampire']);assert.equal(lc.backupDestination(state.monsterHunt).id,'west');
});
