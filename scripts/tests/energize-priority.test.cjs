const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('characters/shared.js','utf8');
const code=source.slice(source.indexOf('  async function energizeLowestMana('),source.indexOf('  async function dashToward('));
function run(members,mp=1000,max=1000){
 const used=[];
 const c={character:{ctype:'mage',max_mp:max,mp,cave:false,name:'M',map:'main'},partyPositions:members,
  currentPartyList:()=>members.map(m=>m.name),sameEventTeamMember:()=>true,cavePartyMembers:()=>[],
  get_player:name=>({name}),is_in_range:()=>true,is_on_cooldown:()=>false,can_use:()=>true,
  use_skill:async(id,t,amount)=>{used.push([t.name,amount]);}};
 vm.createContext(c);vm.runInContext(code+';this.energize=energizeLowestMana;',c);
 return c.energize().then(()=>used);
}
const m=(name,ctype,mp,max=1000)=>({name,ctype,mp,max_mp:max,map:'main'});
test('Energize bevorzugt den Mana-Verbraucher und fuellt ihn mit der Haelfte des Fehlenden auf',async()=>{
 const used=await run([m('Priest','priest',480),m('Rogue','rogue',520)]);
 assert.deepEqual(used,[['Rogue',240]]);
});
test('Nicht-Verbraucher bekommen weiter ein Fuenftel; ueber der Wohlfuehlgrenze nur der Angriffsgeschwindigkeits-Proc',async()=>{
 assert.deepEqual(await run([m('Priest','priest',400)]),[['Priest',120]]);
 assert.deepEqual(await run([m('Rogue','rogue',900)]),[['Rogue',1]]);
 assert.deepEqual(await run([m('Rogue','rogue',800)]),[['Rogue',100]]);
 assert.deepEqual(await run([m('Priest','priest',650)]),[['Priest',1]]);
});
test('Mage-Reserve 25 %: unter der Reserve wird nichts uebertragen',async()=>{
 assert.deepEqual(await run([m('Rogue','rogue',100)],240),[]);
 assert.deepEqual((await run([m('Rogue','rogue',100)],300))[0][1],50);
});
