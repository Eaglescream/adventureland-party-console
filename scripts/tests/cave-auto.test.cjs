const {test}=require('node:test'),assert=require('node:assert/strict');
const {chooseOption}=require('../../runtime/dungeons/cave-policy.ts');
const {decide,newMemory}=require('../../tools/eagle/cave-auto-service.ts');
const E=require('../../runtime/dungeons/cave-options.ts').CAVE_OPTION_EFFECTS;
const opt=(id,label,x)=>Object.assign({id,label},x||{});
test('Toll-Begegnung: harmlos ist Zeit, nie Kampf; Gold nur ohne kostenlose Zeit-Option',()=>{
 const o=[opt('e26_0','Pay',{cost:3000}),opt('e26_1','Fight'),opt('e26_2','Amber',{amber:2}),opt('e26_3','Gold+time',{cost:1000}),opt('e26_4','Wait'),opt('e26_5','Fight six')];
 assert.equal(chooseOption({options:o},{gold:99999,amber:9}).option,'e26_4');
 assert.equal(chooseOption({options:o.filter(x=>x.id!=='e26_4')},{gold:500,amber:0}),null);
 assert.equal(chooseOption({options:o.filter(x=>x.id!=='e26_4')},{gold:5000,amber:0}).option,'e26_3');
});
test('Leave gewinnt; Kampfoptionen (Rettung/Wolfsrudel) werden nie gewaehlt',()=>{
 assert.equal(chooseOption({options:[opt('venture','x'),opt('leave','Leave it and keep going')]},{gold:0,amber:0}).option,'leave');
 const resc=['save','watch','lure','aid','finish','cover'].map(i=>opt(i,i));
 const p=chooseOption({options:resc},{gold:0,amber:0});assert.ok(p&&!['save','finish','aid','lure'].includes(p.option));
 assert.equal(chooseOption({options:[opt('save','s'),opt('finish','f')]},{gold:0,amber:0}),null);
});
const mem=()=>newMemory();
const member=(name,o)=>({name,fresh:true,observation:Object.assign({alive:true,cave:{run:'r1',floor:1,paused:false,gold:100,amber:0,remainingMs:9e5,choice:null}},o)});
const view=(over,ms)=>({state:Object.assign({phase:'active',run:'r1',participants:['A','B','C'],commands:{},progress:{enabled:true}},over),members:ms||['A','B','C'].map(n=>member(n))});
const withChoice=(votes)=>{const c={id:'c1',title:'Toll',deadline:Date.now()+50000,resolved:false,votes:votes||{},options:[opt('e26_4','Wait'),opt('e26_1','Fight')]};return ['A','B','C'].map(n=>member(n,{cave:{run:'r1',floor:1,paused:true,gold:100,amber:0,choice:c}}));};
test('Offene Begegnung: Stimme fuer die sichere Option, nur einmal je 6 s',()=>{
 const m=mem();decide(view({}),m,1000);const now=Date.now();
 const p=decide(view({progress:{enabled:false}},withChoice()),m,now);
 assert.equal(p.kind,'vote');assert.equal(p.body.option,'e26_4');assert.equal(p.body.choice,'c1');
 assert.equal(decide(view({progress:{enabled:false}},withChoice()),m,now+1000).kind,'none');
});
test('Ohne vorherigen Auto-Travel (Absicht) passiert nichts',()=>{
 const m=mem();assert.equal(decide(view({progress:{enabled:false}},withChoice()),m,Date.now()).kind,'none');
});
test('Gefallener wird wiederbelebt, danach startet der Auto-Travel wieder',()=>{
 const m=mem();decide(view({}),m,1000);const now=Date.now();
 const dead=['A','B','C'].map(n=>member(n,n==='B'?{alive:false}:{}));
 const p=decide(view({progress:{enabled:false}},dead),m,now);assert.equal(p.kind,'revive');
 const ok=['A','B','C'].map(n=>member(n));
 const r=decide(view({progress:{enabled:false}},ok),m,now+20000);assert.equal(r.kind,'resume');assert.equal(r.body.enabled,true);
});
test('Nutzer schaltet Auto-Travel aus (ohne Begegnung): Absicht endet, keine Automatik',()=>{
 const m=mem();decide(view({}),m,1000);
 decide(view({progress:{enabled:false}}),m,2000);assert.equal(m.intent,false);
 assert.equal(decide(view({progress:{enabled:false}}),m,60000).kind,'none');
});
test('Zeit abgelaufen (held, alle draussen): release, damit die Gruppe zur normalen Aufgabe zurueckkehrt',()=>{
 const m=mem();decide(view({}),m,1000);
 const out=['A','B','C'].map(n=>member(n,{cave:null}));
 const p=decide(view({phase:'held',progress:undefined},out),m,5000);assert.equal(p.kind,'release');assert.equal(p.body.action,'release');
});
test('Optionstabelle deckt alle Begegnungen',()=>{assert.equal(E.e35_2,'venture');assert.equal(E.e31_1,'leave');assert.equal(E.e26_4,'time');});

test('Echte Zweier-Auswahlen aus dem Lauf: harmlose Werkzeug/Lampe/Ansehen-Option, Kampf und Risiko nie',()=>{
 assert.equal(chooseOption({options:[opt('e38_1','lamp'),opt('e38_2','decoy')]},{gold:0,amber:0}).option,'e38_1');
 assert.equal(chooseOption({options:[opt('e31_0','Open'),opt('e31_2','story')]},{gold:0,amber:0}).option,'e31_0');
 assert.equal(chooseOption({options:[opt('e10_0','wolves'),opt('e10_3','purse')]},{gold:0,amber:0}),null);
 assert.equal(chooseOption({options:[opt('save','s'),opt('finish','f')]},{gold:0,amber:0}),null);
});
