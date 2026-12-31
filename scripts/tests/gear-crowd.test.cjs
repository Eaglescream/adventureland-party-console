const {test}=require('node:test'),assert=require('node:assert/strict');
const {observeCrowd,crowdLevel,addCrowdSample,averagePlayers,alternatives}=require('../../runtime/gear-plan/crowd.ts');
const rep=(at,players,extra={})=>({farmCompetition:{at,areaId:'A',map:'cave',radius:400,monsters:{bat:3},players,...extra}});
test('Fremde werden vereinigt, eigene Charaktere zaehlen nicht',()=>{
 const st={characters:{R:rep(1000,['X','Y','H']),H:rep(1000,['X','Z']),M:{}}};
 const c=observeCrowd(st,1000);assert.deepEqual(c.players,['X','Y','Z']);assert.deepEqual(c.reporters.sort(),['H','R']);
});
test('alte oder tote Meldungen zaehlen nicht',()=>{
 assert.equal(observeCrowd({characters:{R:rep(1000,['X'])}},40000),null);
 assert.equal(observeCrowd({characters:{R:{...rep(1000,['X']),rip:true}}},1000),null);
});
test('Stufen: 0 ruhig, 1-2 geteilt, 3+ voll',()=>{assert.deepEqual([0,1,2,3,7].map(crowdLevel),['quiet','shared','shared','crowded','crowded']);});
test('Verlauf mittelt nur das 30-Minuten-Fenster und vergisst nach 6 h',()=>{
 let h=[];const now=10*3600_000;
 for(const [age,n] of [[7*3600_000,9],[40*60_000,6],[10*60_000,2],[5*60_000,4]]) h=addCrowdSample(h,{areaId:'A',map:'m',players:new Array(n).fill('p'),monsters:{b:1},at:now-age,radius:1,reporters:[]});
 h=addCrowdSample(h,{areaId:'A',map:'m',players:[],monsters:{},at:now,radius:1,reporters:[]});
 assert.ok(!h.some(s=>s.players===9));
 const a=averagePlayers(h,'A',now);assert.equal(a.samples,3);assert.equal(a.avg,2);
});
test('Ausweichplaetze: ruhig vor unbekannt vor voll, nicht beobachtete Karten bleiben unbekannt',()=>{
 const st={bestiaryCatalog:[{id:'bat',spawnRecords:[{map:'cave',x:1,y:1,count:5,boundary:[0,0,1,1]},{map:'cave',x:2,y:2,count:3,boundary:[2,2,3,3]},{map:'old',x:3,y:3,count:9,boundary:[5,5,6,6]},{map:'x',x:4,y:4,count:99,boundary:[0,0,1,1],restrictions:['ignore']}]}]};
 const area=b=>JSON.stringify(['m',[{boundary:b}]]);
 const now=1e7,h=[{at:now-1000,areaId:area([0,0,1,1]),map:'cave',players:5,monsters:3},{at:now-1000,areaId:area([5,5,6,6]),map:'old',players:0,monsters:3}];
 const alt=alternatives(st,'bat',h,now);
 assert.deepEqual(alt.map(a=>[a.map,a.level]),[['old','quiet'],['cave','unknown'],['cave','crowded']]);
});
const {crowdedLongEnough,pickAlternative}=require('../../runtime/gear-plan/crowd.ts');
test('Weggehen, wenn das Gebiet 8 Minuten ueberwiegend voll war (75 % der Proben) und genug Proben vorliegen',()=>{
 const now=1e7,mk=(n,every=30_000,players=3)=>Array.from({length:n},(_,i)=>({at:now-i*every,areaId:'A',map:'m',players,monsters:1}));
 assert.equal(crowdedLongEnough(mk(20),'A',now),true);
 assert.equal(crowdedLongEnough(mk(10),'A',now),false);assert.equal(crowdedLongEnough(mk(20,30_000,2),'A',now),false);
 const mixed=mk(20);mixed[5].players=2;mixed[9].players=0;assert.equal(crowdedLongEnough(mixed,'A',now),true);
 const calm=mk(20);for(let i=0;i<10;i++)calm[i].players=1;assert.equal(crowdedLongEnough(calm,'A',now),false);
 assert.equal(crowdedLongEnough(mk(20),'B',now),false);
});
test('Ausweichplatz: nie das aktuelle Gebiet, nie ein volles',()=>{
 const area=b=>JSON.stringify(['m',[{boundary:b}]]);
 const st={bestiaryCatalog:[{id:'bat',spawnRecords:[{map:'cave',x:5,y:5,count:9,boundary:[0,0,10,10]},{map:'cave',x:50,y:50,count:3,boundary:[40,40,60,60]}]}]};
 const now=1e7;
 assert.equal(pickAlternative(st,'bat',[],now,area([0,0,10,10])).x,50);
 const full=[{at:now-1000,areaId:area([40,40,60,60]),map:'cave',players:5,monsters:1}];
 assert.equal(pickAlternative(st,'bat',full,now,area([0,0,10,10])),null);
});
