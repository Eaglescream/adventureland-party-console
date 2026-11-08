const test=require('node:test'),assert=require('node:assert/strict');
const {activeAssignments,onlineNames}=require('../../tools/eagle/gear-live.ts');
test('Gearplan gilt nur fuer online befindliche Charaktere',()=>{
 const a=[{character:'Mage'},{character:'Heal'},{character:'Rogue'}];
 const state={roster:[{name:'Mage',online:true},{name:'Heal',online:false},{name:'Rogue',online:true}]};
 assert.deepEqual(activeAssignments(a,state).map(x=>x.character),['Mage','Rogue']);
 assert.deepEqual([...onlineNames(state)],['Mage','Rogue']);
 assert.equal(activeAssignments(a,{}).length,3,'ohne Roster kein Filter');
});
