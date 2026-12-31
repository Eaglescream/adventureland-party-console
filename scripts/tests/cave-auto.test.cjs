const {test}=require('node:test'),assert=require('node:assert/strict');
const {chooseOption,worthBuying}=require('../../runtime/dungeons/cave-policy.ts');
const {decide,newMemory}=require('../../tools/eagle/cave-auto-service.ts');
const E=require('../../runtime/dungeons/cave-options.ts').CAVE_OPTION_EFFECTS;
const opt=(id,label,x)=>Object.assign({id,label},x||{});
const B={gold:99999,amber:9};
test('Escort schlaegt Weitergehen und Amber-Geschenke',()=>{
 assert.equal(chooseOption({options:[opt('e45_0','Walk','x'),opt('e45_5','Sorry')]},B).option,'e45_0');
 assert.equal(chooseOption({options:[opt('e35_0','Walk'),opt('e35_4','Take 1 Amber')]},B).option,'e35_0');
});
test('Kaempfe sind erlaubt: Streitfall beide bekaempfen, Rettung retten; nie bad_double/finish',()=>{
 assert.equal(chooseOption({options:['left','both','neither','peace'].map(i=>opt(i,i,i==='peace'?{cost:3000}:{}))},B).option,'both');
 assert.equal(chooseOption({options:['save','watch','finish','cover'].map(i=>opt(i,i))},B).option,'save');
 assert.equal(chooseOption({options:[opt('e26_5','Fight six'),opt('e26_1','Fight three')]},B).option,'e26_1');
 assert.equal(chooseOption({options:[opt('finish','f'),opt('e26_5','x')]},B),null);
});
test('Zoll: immer Gold statt Amber; ohne Gold die Wartezeit',()=>{
 const o=[opt('e26_0','Pay',{cost:3000}),opt('e26_2','Amber',{amber:2})];
 assert.equal(chooseOption({options:o},B).option,'e26_0');
 assert.equal(chooseOption({options:[...o,opt('e26_4','Wait')]},{gold:100,amber:9}).option,'e26_4');
 assert.equal(chooseOption({options:o},{gold:100,amber:9}).option,'e26_2');
});
test('Haendler: Shop ansehen schlaegt Weitergehen; Werkzeug/Lampe/Geschenk sind ok',()=>{
 assert.equal(chooseOption({options:[opt('e31_0','Open'),opt('e31_5','Leave it for another day')]},B).option,'e31_0');
 assert.equal(chooseOption({options:[opt('e38_1','lamp'),opt('e38_2','decoy')]},B).option,'e38_1');
});
test('Kaufen: nur Teures im Budget, billiger Kram und Verkauftes nie',()=>{
 assert.equal(worthBuying({name:'cave_tunnelaxe',price:6000,sold:false},9000),true);
 assert.equal(worthBuying({name:'cave_tunnelaxe',price:6000,sold:false},5000),false);
 assert.equal(worthBuying({name:'scroll1',price:6000,sold:false},9000),false);
 assert.equal(worthBuying({name:'cave_reedscythe',price:2500,sold:false},9000),false);
 assert.equal(worthBuying({name:'cave_tunnelaxe',price:6000,sold:true},9000),false);
});
const member=(name,o)=>({name,fresh:true,observation:Object.assign({alive:true,cave:{run:'r1',floor:1,paused:false,gold:20000,amber:5,remainingMs:9e5,choice:null,points:[{id:'dn',label:'Stairs down',map:'zone_r1_1',x:300,y:400,down:true,locked:true}]}},o)});
const view=(over,ms)=>({state:Object.assign({phase:'active',run:'r1',participants:['A','B','C'],commands:{},progress:{enabled:true}},over),members:ms||['A','B','C'].map(n=>member(n))});
const cv=(c)=>({run:'r1',floor:1,paused:false,gold:20000,amber:5,remainingMs:9e5,choice:null,points:[{id:'dn',label:'Stairs down',map:'zone_r1_1',x:300,y:400,down:true,locked:true}],...c});
const choiceMembers=(choice)=>['A','B','C'].map(n=>member(n,{cave:cv({paused:!choice.resolved,choice})}));
const mkChoice=(o)=>Object.assign({id:'c1',title:'Lost Traveler',deadline:Date.now()+50000,resolved:false,votes:{},options:[opt('e45_0','Walk'),opt('e45_5','Sorry')]},o);
test('Betreten: Auto-Travel gilt ab Lauf-Start als gewuenscht, dann startet die Automatik ihn',()=>{
 const m=newMemory();const p=decide(view({progress:{enabled:false}}),m,Date.now());
 assert.equal(m.intent,true);assert.equal(p.kind,'resume');assert.equal(p.body.enabled,true);
});
test('Escort: Wahl merkt sich den Lauf; danach Wegpunkt zu den gesperrten Treppen, kein Auto-Resume',()=>{
 const m=newMemory();decide(view({}),m,1000);const now=Date.now();
 const v=decide(view({progress:{enabled:false}},choiceMembers(mkChoice())),m,now);assert.equal(v.kind,'vote');assert.equal(v.body.option,'e45_0');assert.ok(m.escort);
 const resolved=choiceMembers(mkChoice({resolved:true}));
 const w=decide(view({progress:{enabled:false}},resolved),m,now+3000);
 assert.equal(w.kind,'waypoint');assert.equal(w.body.action,'waypoint');assert.equal(w.body.x,300);assert.equal(w.body.map,'zone_r1_1');
 assert.equal(decide(view({progress:{enabled:false}},resolved),m,now+5000).kind,'none');
});
test('Escort: Treppen entsperrt -> Escort beendet, Auto-Travel startet wieder',()=>{
 const m=newMemory();decide(view({}),m,1000);const now=Date.now();
 decide(view({progress:{enabled:false}},choiceMembers(mkChoice())),m,now);
 const open=['A','B','C'].map(n=>member(n,{cave:cv({choice:mkChoice({resolved:true}),points:[{id:'dn',label:'d',map:'zone_r1_1',x:300,y:400,down:true,locked:false}]})}));
 const r=decide(view({progress:{enabled:false}},open),m,now+20000);assert.equal(m.escort,undefined);assert.equal(r.kind,'resume');
});
test('Escort: erst die uebrigen Pflichtraeume des Stockwerks, dann mit dem Schuetzling zu den Treppen',()=>{
 const m=newMemory();decide(view({}),m,1000);const now=Date.now();
 const pts=(done3)=>[{id:'dn',label:'d',map:'zone_r1_1',x:300,y:400,down:true,locked:true},{id:'room:5',kind:'room',label:'r5',map:'zone_r1_1',x:100,y:100,required:true,done:false},{id:'room:3',kind:'room',label:'r3',map:'zone_r1_1',x:200,y:100,required:true,done:done3}];
 const mem=(choice,done3)=>['A','B','C'].map(n=>member(n,{cave:cv({paused:!!choice&&!choice.resolved,choice,points:pts(done3)})}));
 decide(view({progress:{enabled:true},travel:{target:{id:'room:5'},stage:'travelling'}},mem(null,false)),m,now-4000);
 const v=decide(view({progress:{enabled:false}},mem(mkChoice(),false)),m,now);assert.equal(v.kind,'vote');assert.ok(m.escort);
 const a=decide(view({progress:{enabled:false}},mem(mkChoice({resolved:true}),false)),m,now+3000);
 assert.notEqual(a.kind,'waypoint');assert.equal(a.kind,'resume');assert.ok(m.escort);
 const b=decide(view({progress:{enabled:false}},mem(mkChoice({resolved:true}),true)),m,now+20000);
 assert.equal(b.kind,'waypoint');assert.equal(b.body.x,300);
});
test('Shop: nach geloester Begegnung wird der teure Gegenstand gekauft, nur einmal',()=>{
 const m=newMemory();decide(view({}),m,1000);const now=Date.now();
 decide(view({progress:{enabled:false}},choiceMembers(mkChoice({id:'s0'}))),m,now-50000);
 const ch=mkChoice({id:'s1',title:'Shop',resolved:true,options:[],shop:{room:'1:shop',name:'cave_tunnelaxe',price:6000,sold:false,nearby:true}});
 const ms=choiceMembers(ch);const b=decide(view({progress:{enabled:false}},ms),m,now);
 assert.equal(b.kind,'buy');assert.equal(b.body.cost,6000);assert.equal(b.body.confirmed,true);
 assert.notEqual(decide(view({progress:{enabled:false}},ms),m,now+9000).kind,'buy');
});
test('Gefallener wird wiederbelebt',()=>{
 const m=newMemory();decide(view({}),m,1000);
 const dead=['A','B','C'].map(n=>member(n,n==='B'?{alive:false}:{}));
 assert.equal(decide(view({progress:{enabled:false}},dead),m,Date.now()).kind,'revive');
});
test('Nutzer schaltet Auto-Travel aus: Absicht endet nur ohne Escort/Tote/Begegnung',()=>{
 const m=newMemory();decide(view({}),m,1000);
 decide(view({progress:{enabled:false}}),m,2000);assert.equal(m.intent,false);
});
test('Zeit abgelaufen: release',()=>{
 const m=newMemory();decide(view({}),m,1000);
 const out=['A','B','C'].map(n=>member(n,{cave:null}));
 assert.equal(decide(view({phase:'held',progress:undefined},out),m,5000).kind,'release');
});
test('Optionstabelle',()=>{assert.equal(E.e35_2,'venture');assert.equal(E.e45_0,'escort');});

test('Wiederbelebungs-Abfrage (A Hand in the Dark): am Ort fuer 1 Amber, bei knappem Amber gratis am Eingang',()=>{
 const {chooseOption}=require('../../runtime/dungeons/cave-policy.ts');
 const ch={title:'A Hand in the Dark',options:[{id:'here',label:'Revive here - 1 Amber total',effect:null,cost:0,amber:1,unavailable:null},{id:'landing',label:'Revive at the doorway - free',effect:null,cost:0,amber:0,unavailable:null}]};
 const a=chooseOption(ch,{gold:0,amber:27});assert.equal(a.option,'here');assert.equal(a.amber,1);
 assert.equal(chooseOption(ch,{gold:0,amber:3}).option,'landing');
 assert.equal(chooseOption(ch,{gold:0,amber:0}).option,'landing');
});
