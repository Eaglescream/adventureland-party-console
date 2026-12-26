const {test}=require('node:test'),assert=require('node:assert/strict');
const {chooseOption}=require('../../runtime/dungeons/cave-policy.ts');

// Live 2026-12-26: "Pull the red chain: six level 100 wolves" wurde als beste Antwort gewaehlt -> 28 Tode.
const choice={id:'c',title:'The Handler and the Wolves',options:[
 {id:'e10_0',label:'Pull the red chain: six level 100 wolves',effect:'wolves',cost:0,amber:0,unavailable:null},
 {id:'e10_4',label:'Pay 2,000 cave gold for the locked crate',effect:'venture',cost:2000,amber:0,unavailable:null}]};
test('Woelfe werden nie gerufen; lieber die Kiste oder gar keine Antwort',()=>{
 assert.equal(chooseOption(choice,{gold:17500,amber:30}).option,'e10_4');
 assert.equal(chooseOption(choice,{gold:0,amber:30}),null);
});
