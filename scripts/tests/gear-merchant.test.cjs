const {test}=require('node:test'),assert=require('node:assert/strict');
const {planMerchant,stepCommand}=require('../../runtime/gear-plan/merchant.ts');
const row=(character,slot,status,name,level,where,extra={})=>({character,slot,status,item:name,level:extra.want??level,stock:{name,level,count:1,where},...extra});
const st=(over={})=>({merchantCharacter:'M',characters:{M:{items:[{slot:3,item:{name:'coat',level:9}}]}},bankSnapshot:{packs:{items0:[null,{slot:1,item:{name:'intearring',level:2}},{slot:2,item:{name:'dexearring',level:1}}]}},autoCompounds:{M:[]},...over});
test('Teil beim Haendler wird uebergeben und soll gleich angelegt werden',()=>{
 const s=planMerchant([row('R','chest','have','coat',9,'M')],st());
 assert.deepEqual(s.map(x=>x.kind),['give']);const b=stepCommand(s[0]);
 assert.deepEqual([b.type,b.slot,b.target,b.equipOnDelivery],['give',3,'R',true]);
});
test('give traegt den echten Zustand des Teils (stat_type), sonst findet der Charakter es zum Anlegen nicht',()=>{
 const state=st({characters:{M:{items:[{slot:3,item:{name:'coat',level:9,stat_type:'dex'},meta:{definition:{stat:2}}}]}}});
 const s=planMerchant([row('R','chest','have','coat',9,'M')],state);
 assert.deepEqual(s.map(x=>x.kind),['give']);
 assert.deepEqual(stepCommand(s[0]).item,{name:'coat',level:9,stat_type:'dex'});
});
test('Teil in der Bank wird zuerst zum Haendler geholt',()=>{
 const all=planMerchant([row('H','earring1','have','intearring',2,'Bank items0')],st());
 assert.deepEqual(all.map(x=>x.kind),['collect','withdraw']);assert.equal(stepCommand(all[0]).mode,'merchant');assert.deepEqual(stepCommand(all[0]).item,{name:'intearring',level:2});
 assert.equal(planMerchant([row('H','earring1','have','intearring',2,'Bank items0')],st({autoItemMarks:{M:{'intearring@+2':'merchant'}}})).map(x=>x.kind).join(),'withdraw');
 const s=all.filter(x=>x.kind==='withdraw');
 assert.deepEqual([s[0].kind,s[0].pack,s[0].slot],['withdraw','items0',1]);assert.equal(stepCommand(s[0]).type,'withdraw');
});
test('Teil bei einem anderen Kaempfer: nur Hinweis, kein Befehl',()=>{
 const s=planMerchant([row('H','amulet','have','intamulet',2,'EagleRogue')],st());
 assert.equal(s[0].kind,'note');assert.equal(stepCommand(s[0]),null);
});
test('Upgrade: Bank-Teil bekommt die fehlenden Stufen, hoechstens bis +13',()=>{
 const s=planMerchant([row('R','chest','upgrade','dexearring',1,'Bank items0',{want:4,worn:{name:'dexearring',level:3},steps:{kind:'upgrade',copies:1,scrollHours:0,feasible:true}})],st());
 assert.equal(s[0].upgradeTiers,3);assert.equal(stepCommand(s[0]).upgradeTiers,3);
});
test('Compound: Auto-Compound wird einmal je Teil angelegt, nicht doppelt und nicht wenn schon hoch genug',()=>{
 const r=(c)=>row(c,'ring1','upgrade','dexearring',1,'Bank items0',{want:4,worn:{name:'dexearring',level:3},steps:{kind:'compound',copies:3,scrollHours:0,feasible:true}});
 assert.equal(planMerchant([r('R'),r('H')],st()).length,1);
 assert.equal(planMerchant([r('R')],st({autoCompounds:{M:[{name:'dexearring',targetTier:4}]}})).length,0);
 assert.equal(planMerchant([r('R')],st({autoCompounds:{M:[{name:'dexearring',targetTier:2}]}})).length,1);
});
test('ein Stueck wird nie zweimal vergeben, der Haendler selbst bekommt nichts zugeteilt',()=>{
 const a=row('R','chest','have','coat',9,'M'),b=row('H','chest','have','coat',9,'M');
 assert.equal(planMerchant([a,b],st()).filter(x=>x.kind==='give').length,1);
 assert.equal(planMerchant([row('M','chest','have','coat',9,'x')],st()).length,0);
 assert.deepEqual(planMerchant([a],{...st(),merchantCharacter:undefined}),[]);
});

test('Stufenweise: Bank-Teil +7 bei getragenem +7 geht nur auf +8, nicht gleich auf das Ziel',()=>{
 const r=row('R','mainhand','upgrade','dexearring',1,'Bank items0',{want:9,worn:{name:'dexearring',level:1},steps:{kind:'upgrade',copies:1,scrollHours:0,feasible:true}});
 const s=planMerchant([r],st());assert.equal(s[0].upgradeTiers,1);
 const low=row('R','mainhand','upgrade','dexearring',1,'Bank items0',{want:9,worn:{name:'dexearring',level:5},steps:{kind:'upgrade',copies:1,scrollHours:0,feasible:true}});
 assert.equal(planMerchant([low],st())[0].upgradeTiers,5);
});
test('Ist das Bank-Teil besser als das Getragene, wird getauscht statt weiter upgegradet',()=>{
 const r=row('H','earring1','upgrade','intearring',2,'Bank items0',{want:5,worn:{name:'intearring',level:1},steps:{kind:'upgrade',copies:1,scrollHours:0,feasible:true}});
 const s=planMerchant([r],st()).filter(x=>x.kind!=='collect');assert.equal(s[0].kind,'withdraw');assert.equal(s[0].upgradeTiers,undefined);
});
test('Offering-Check: lohnt es nicht, wird nichts geholt; sonst entsteht erst die Regel, dann der Auftrag',()=>{
 const r=row('R','mainhand','upgrade','dexearring',7,'Bank items0',{want:9,worn:{name:'dexearring',level:7},steps:{kind:'upgrade',copies:1,scrollHours:0,feasible:true}});
 const state=st({bankSnapshot:{packs:{items0:[null,{slot:1,item:{name:'dexearring',level:7}}]}}});
 const no=planMerchant([r],state,()=>({ok:false,offering:null,options:[],best:null,limit:1,reason:'zu teuer'}));
 assert.deepEqual(no.map(x=>x.kind),['note']);assert.match(no[0].why,/zu teuer/);
 const yes=()=>({ok:true,offering:'offering',options:[],best:{chance:1,cost:5e6,offering:'offering'},limit:9e9,reason:''});
 const s=planMerchant([r],state,yes);assert.deepEqual(s.map(x=>x.kind),['rule','withdraw']);
 assert.deepEqual(stepCommand(s[0]).rule,{name:'dexearring',floor:7,ceiling:8,offering:'offering',required:false});
 assert.equal(stepCommand(s[0]).type,'upgrade-offering-rule');
 // eigene Regel hat Vorrang: keine zweite anlegen
 const own=planMerchant([r],{...state,upgradeOfferingRules:[{name:'dexearring',floor:5,ceiling:9,offering:'offeringp'}]},yes);
 assert.deepEqual(own.map(x=>x.kind),['withdraw']);
});
test('Stat-Scroll vor der Auslieferung: Hauptattribut der Klasse, oder stat_type des Plans; nur wenn das Teil Stats annimmt und noch keins hat',()=>{
 const withEntry=(item,def)=>st({characters:{M:{items:[{slot:3,item,meta:{definition:def}}]}}});
 const r=(extra={})=>({...row('R','chest','have','coat',9,'M'),ctype:'rogue',...extra});
 let s=planMerchant([r()],withEntry({name:'coat',level:9},{stat:2}));
 assert.deepEqual(s.map(x=>x.kind),['stat']);assert.deepEqual([stepCommand(s[0]).type,stepCommand(s[0]).statType,stepCommand(s[0]).slot],['stat-scroll-mark','dex',3]);
 s=planMerchant([r({ctype:'mage'})],withEntry({name:'coat',level:9},{stat:2}));assert.equal(s[0].statType,'int');
 s=planMerchant([r({statType:'vit'})],withEntry({name:'coat',level:9},{stat:2}));assert.equal(s[0].statType,'vit');
 assert.deepEqual(planMerchant([r()],withEntry({name:'coat',level:9,stat_type:'dex'},{stat:2})).map(x=>x.kind),['give']);
 assert.deepEqual(planMerchant([r()],withEntry({name:'coat',level:9},{})).map(x=>x.kind),['give']);
 const pending={...withEntry({name:'coat',level:9},{stat:2}),statScrolls:{M:[{slot:3}]}};
 assert.deepEqual(planMerchant([r()],pending),[]);
});

test('Compound: Offering-Regeln je Stufe, wo ein Offering lohnt; eigene Regeln bleiben, der Compound wird nicht blockiert',()=>{
 const r=row('R','ring1','upgrade','dexearring',1,'Bank items0',{want:3,worn:{name:'dexearring',level:3},steps:{kind:'compound',copies:3,scrollHours:0,feasible:true}});
 const dec=(n,l)=>({ok:true,offering:l===1?'offeringp':null,options:[],best:{chance:0.9,cost:1e6,offering:l===1?'offeringp':null},limit:9e9,reason:''});
 const s=planMerchant([r],st(),dec);
 assert.deepEqual(s.map(x=>x.kind),['rule','compound']);assert.deepEqual(s[0].rule,{name:'dexearring',floor:1,ceiling:2,offering:'offeringp',required:false});
 const own=planMerchant([r],st({upgradeOfferingRules:[{name:'dexearring',floor:1,ceiling:2,offering:'offering'}]}),dec);
 assert.deepEqual(own.map(x=>x.kind),['compound']);
});

test('Compound: unbezahlbare Offering-Wahl (ok=false) legt keine Regel an, der Compound laeuft weiter',()=>{
 const r=row('R','ring1','upgrade','dexearring',1,'Bank items0',{want:2,worn:{name:'dexearring',level:3},steps:{kind:'compound',copies:3,scrollHours:0,feasible:true}});
 const bad=()=>({ok:false,offering:'offering',options:[],best:{chance:0.6,cost:9e12,offering:'offering'},limit:1e8,reason:'zu teuer'});
 assert.deepEqual(planMerchant([r],st(),bad).map(x=>x.kind),['compound']);
});

test('Laden-Teil mit Zielstufe: Auto-Upgrade-Regel auf +0 und ein Grundteil kaufen, nichts doppelt',()=>{
 const r={character:'R',slot:'chest',status:'farm',item:'coat',level:9,route:{kind:'npc',hours:0},steps:{kind:'upgrade',copies:3,scrollHours:0,feasible:true}};
 const s=planMerchant([r,{...r,character:'H'}],st({purchases:{M:[]}}));
 assert.deepEqual(s.map(x=>x.kind),['upgradeRule','buy']);
 assert.deepEqual([s[0].tiers,s[0].quantity],[5,2]);
 assert.deepEqual([stepCommand(s[0]).type,stepCommand(s[0]).slot,stepCommand(s[0]).tiers,stepCommand(s[0]).item.level],['auto-upgrade-mark',-1,5,0]);
 assert.deepEqual([stepCommand(s[1]).type,stepCommand(s[1]).item.name],['buy-copy','coat']);
 const done=planMerchant([r],st({purchases:{M:[{name:'coat'}]},autoUpgradeMarks:{M:{'coat@+0':{tiers:5,quantity:1}}}}));
 assert.deepEqual(done,[]);
 assert.deepEqual(planMerchant([{...r,route:{kind:'drop',hours:1}}],st()).map(x=>x.kind),[]);
});

test('Reserveteil im Beutel des Haendlers (gleiche Stufe wie getragen) wird direkt eine Stufe hoeher markiert',()=>{
 const r=row('H','pants','upgrade','coat',9,'M',{want:9,worn:{name:'coat',level:9},steps:{kind:'upgrade',copies:1,scrollHours:0,feasible:true}});
 const r2={...r,level:12,item:'coat'};
 const state=st({characters:{M:{items:[{slot:3,item:{name:'coat',level:9}}]}},upgrades:{M:[]}});
 const s=planMerchant([r2],state);
 assert.deepEqual(s.map(x=>[x.kind,x.tiers]),[['upgradeMark',1]]);
 assert.deepEqual([stepCommand(s[0]).type,stepCommand(s[0]).slot,stepCommand(s[0]).tiers],['upgrade-mark',3,1]);
 assert.deepEqual(planMerchant([r2],{...state,upgrades:{M:[{slot:3}]}}),[]);
});

test('Auto-Upgrade-Regel folgt dem Getragenen: Ziel = getragene Stufe + 1, Menge bleibt wie vom Nutzer gesetzt',()=>{
 const r={character:'R',slot:'chest',status:'farm',item:'coat',level:9,worn:{name:'coat',level:5},route:{kind:'npc',hours:0},steps:{kind:'upgrade',copies:3,scrollHours:0,feasible:true}};
 const fresh=planMerchant([r],st({purchases:{M:[{name:'coat'}]}}));assert.equal(fresh[0].tiers,6);
 const up=planMerchant([r],st({purchases:{M:[{name:'coat'}]},autoUpgradeMarks:{M:{'coat@+0':{tiers:5,quantity:1}}}}));
 assert.deepEqual(up.map(x=>x.kind),['upgradeRuleUpdate']);
 assert.deepEqual(stepCommand(up[0]),{character:'M',type:'update-auto-upgrade-rule',ruleKey:'coat@+0',tiers:6});
 assert.equal(planMerchant([{...r,worn:{name:'coat',level:8}}],st({purchases:{M:[{name:'coat'}]},autoUpgradeMarks:{M:{'coat@+0':{tiers:9,quantity:1}}}})).length,0);
});

test('Mehrere Bedarfe fuer dasselbe Laden-Teil: die Regel nimmt die niedrigste Zielstufe',()=>{
 const base={status:'farm',item:'coat',level:9,route:{kind:'npc',hours:0},steps:{kind:'upgrade',copies:3,scrollHours:0,feasible:true}};
 const a={...base,character:'R',slot:'chest',worn:{name:'wattire',level:6}},b2={...base,character:'H',slot:'chest',worn:{name:'coat',level:7}};
 const s=planMerchant([a,b2],st({purchases:{M:[{name:'coat'}]},autoUpgradeMarks:{M:{'coat@+0':{tiers:9,quantity:2}}}}));
 assert.equal(s[0].tiers,5);
});

test('Gedroppte Planteile im Beutel eines Kaempfers werden per Auto-Markierung zum Haendler geholt, nicht wenn sie gleich angelegt werden',()=>{
 const rows=[row('R','chest','upgrade','wattire',9,'Bank items0',{want:9,worn:{name:'wattire',level:6},steps:{kind:'upgrade',copies:1,scrollHours:0,feasible:true}}),
  {character:'H',slot:'pants',status:'upgrade',item:'wbreeches',level:9,worn:{name:'wbreeches',level:6},steps:{kind:'upgrade'},stock:{name:'wbreeches',level:7,count:1,where:'H'}}];
 const state=st({characters:{M:{items:[]},R:{items:[{slot:1,item:{name:'wattire',level:0}},{slot:2,item:{name:'wattire',level:0}},{slot:3,item:{name:'junk',level:0}}]},H:{items:[{slot:1,item:{name:'wbreeches',level:7}}]}},autoItemMarks:{M:{}}});
 const s=planMerchant(rows,state).filter(x=>x.kind==='collect');
 assert.deepEqual(s.map(x=>[x.target,x.item.name,x.item.level]),[['R','wattire',0]]);
 assert.deepEqual(stepCommand(s[0]),{character:'M',type:'auto-item-mark',item:{name:'wattire',level:0},mode:'merchant',action:'set'});
 const have={...state,autoItemMarks:{M:{'wattire@+0':'merchant'}}};
 assert.equal(planMerchant(rows,have).filter(x=>x.kind==='collect').length,0);
});

test('Kauf nur so viele Grundteile wie noetig, nicht mehr als die Regelmenge',()=>{
 const r={character:'R',slot:'chest',status:'farm',item:'coat',level:9,route:{kind:'npc',hours:0},steps:{kind:'upgrade',copies:3,scrollHours:0,feasible:true}};
 const s=planMerchant([r],st({purchases:{M:[]},autoUpgradeMarks:{M:{'coat@+0':{tiers:5,quantity:2}}}}));
 assert.equal(s.find(x=>x.kind==='buy').count,2);
 assert.equal(planMerchant([r],st({purchases:{M:[{name:'coat'},{name:'coat'}]},autoUpgradeMarks:{M:{'coat@+0':{tiers:5,quantity:2}}}})).filter(x=>x.kind==='buy').length,0);
});

test('Bis +5 in einem Zug, darueber nur sichere Stufen mitnehmen, riskante nicht',()=>{
 const r={character:'R',slot:'chest',status:'farm',item:'coat',level:9,worn:{name:'coat',level:6},route:{kind:'npc',hours:0},steps:{kind:'upgrade',copies:3,scrollHours:0,feasible:true}};
 const chance={7:0.99,8:0.95,9:0.6};
 const decide=(item,l)=>({ok:true,offering:null,best:null,limit:null,reason:'',options:[{offering:null,chance:chance[l]??0.1,cost:1}]});
 const tiers=(row,d)=>planMerchant([row],st({purchases:{M:[{name:'coat'}]}}),d).find(x=>x.kind==='upgradeRule').tiers;
 assert.equal(tiers(r,decide),9);
 assert.equal(tiers(r),7);
 assert.equal(tiers({...r,worn:{name:'coat',level:0}}),5);
 assert.equal(tiers({...r,worn:{name:'coat',level:3}}),5);
});

test('Stat-Scroll erst, wenn das Teil nicht mehr hochgestuft wird',()=>{
 const rows=[{character:'R',slot:'helmet',status:'have',item:'helmet',level:6,ctype:'mage',stock:{name:'helmet',level:6,count:1,where:'M'}}];
 const mk=(extra)=>st({characters:{M:{items:[{slot:4,item:{name:'helmet',level:6},meta:{definition:{stat:1}}}]}},...extra});
 const kinds=(s)=>planMerchant(rows,s).map(x=>x.kind);
 assert.deepEqual(kinds(mk({})),['stat']);
 assert.deepEqual(kinds(mk({autoUpgradeMarks:{M:{'helmet@+0':{tiers:7,quantity:1}}}})),[]);
 assert.deepEqual(kinds(mk({autoUpgradeMarks:{M:{'helmet@+0':{tiers:6,quantity:1}}}})),['stat']);
 assert.deepEqual(kinds(mk({upgrades:{M:[{slot:4}]}})),[]);
});

test('Aufgebrauchte Regel (Menge 0) wird mit Menge >= 1 neu aufgeladen, sonst lehnt der Server das Update ab',()=>{
 const r={character:'R',slot:'chest',status:'farm',item:'coat',level:9,worn:{name:'coat',level:5},route:{kind:'npc',hours:0},steps:{kind:'upgrade',copies:3,scrollHours:0,feasible:true}};
 const s=planMerchant([r],st({purchases:{M:[{name:'coat'}]},autoUpgradeMarks:{M:{'coat@+0':{tiers:6,quantity:0}}}}));
 assert.deepEqual(s.map(x=>x.kind),['upgradeRuleUpdate']);
 assert.deepEqual(stepCommand(s[0]),{character:'M',type:'update-auto-upgrade-rule',ruleKey:'coat@+0',tiers:6,quantity:1});
});

test('Weit unter dem Getragenen liegendes Teil wird nicht zum Hochstufen markiert (stiehlt keine Kaufteile)',()=>{
 const r=row('H','pants','upgrade','coat',9,'M',{want:9,worn:{name:'coat',level:7},steps:{kind:'upgrade',copies:1,scrollHours:0,feasible:true}});
 const state=st({characters:{M:{items:[{slot:3,item:{name:'coat',level:0}}]}},upgrades:{M:[]}});
 assert.equal(planMerchant([{...r,level:9,stock:{name:'coat',level:0,count:1,where:'M'}}],state).filter(x=>x.kind==='upgradeMark').length,0);
 assert.equal(planMerchant([{...r,level:9,stock:{name:'coat',level:6,count:1,where:'M'}}],{...state,characters:{M:{items:[{slot:3,item:{name:'coat',level:6}}]}}}).filter(x=>x.kind==='upgradeMark').length,1);
});

test('Verkaufsregeln fuer Plan-Teile werden entfernt, fremde bleiben',()=>{
 const rows=[row('H','chest','have','wattire',9,'M')];
 const state=st({autoNpcSales:{a:{item:{name:'wattire',level:0}},b:{item:{name:'crabclaw',level:0}}}});
 const un=planMerchant(rows,state).filter(x=>x.kind==='unsell');
 assert.deepEqual(un.map(x=>x.item.name),['wattire']);
});

test('Verkaufsregeln fallen nur fuer Teile weg, die im aktuellen Gearing der Online-Charaktere gebraucht werden',()=>{
 const rows=[row('H','chest','have','wattire',5,'M')];
 const rules={a:{item:{name:'wattire',level:0}},b:{item:{name:'wattire',level:7}}};
 const names=(roster)=>planMerchant(rows,st({autoNpcSales:rules,roster})).filter(x=>x.kind==='unsell').map(x=>x.item.level);
 assert.deepEqual(names([{name:'H',online:true}]),[0]);
 assert.deepEqual(names([{name:'Other',online:true},{name:'H',online:false}]),[]);
});

test('Ein Teil im Beutel, das erst angelegt werden soll (leerer Slot oder niedrigere getragene Stufe), wird nicht abgeholt',()=>{
 const mk=(worn)=>[{character:'R',slot:'helmet',status:'upgrade',item:'helmet',level:9,worn,steps:{kind:'upgrade',copies:1,scrollHours:0,feasible:true},stock:{name:'helmet',level:5,count:1,where:'Bank items0'}}];
 const state=st({characters:{M:{items:[]},R:{items:[{slot:1,item:{name:'helmet',level:5}}]}},autoItemMarks:{M:{}}});
 const n=(worn)=>planMerchant(mk(worn),state).filter(x=>x.kind==='collect').length;
 assert.equal(n(undefined),0);
 assert.equal(n({name:'helmet',level:3}),0);
 assert.equal(n({name:'helmet',level:6}),1);
});

test('Reserve +0 beim Haendler weit unter dem Getragenen (Wanderer-Gear, kein Laden-Teil) bekommt eine Auto-Upgrade-Regel, aber keinen Kauf', () => {
  const heal = (over = {}) => ({ character: 'H', slot: 'helmet', status: 'upgrade', item: 'wcap', level: 9, worn: { name: 'wcap', level: 6 }, stock: { name: 'wcap', level: 0, count: 1, where: 'M' },
    steps: { copies: 2767, scrollHours: 1, kind: 'upgrade', feasible: true }, ...over });
  const state = st({ characters: { M: { items: [{ slot: 3, item: { name: 'wcap', level: 0 } }] } } });
  const s = planMerchant([heal()], state);
  const rule = s.filter((x) => x.kind === 'upgradeRule');
  assert.equal(rule.length, 1);
  assert.deepEqual([rule[0].item, rule[0].tiers, rule[0].quantity], [{ name: 'wcap', level: 0 }, 7, 1]);
  assert.equal(s.filter((x) => x.kind === 'buy').length, 0);
  // vorhandene Regel mit anderer Zielstufe wird nachgezogen
  const upd = planMerchant([heal()], { ...state, autoUpgradeMarks: { M: { 'wcap@+0': { tiers: 5, quantity: 1 } } } }).filter((x) => x.kind === 'upgradeRuleUpdate');
  assert.equal(upd.length, 1); assert.equal(upd[0].tiers, 7);
  // Teil liegt nicht beim Haendler (anderer Charakter/Bank): keine Regel
  assert.equal(planMerchant([heal({ stock: { name: 'wcap', level: 0, count: 1, where: 'Bank items0' } })], state).filter((x) => x.kind === 'upgradeRule').length, 0);
});

test('WTB fuer Grundteile: Auftrag nur ohne vorhandenen Auftrag, mit begruendetem Preis und kleiner Menge', () => {
  const { planMerchant, stepRequest } = require('../../runtime/gear-plan/merchant.ts');
  const entry = (item, qty, kind, text, status = 'farm') => ({ item, qty, characters: ['E'], status, hours: 1, maxLevel: 0, scrollHours: 0, route: { kind, hours: 1, text } });
  const state = { merchantCharacter: 'M', characters: { M: { items: [] } }, standBids: {} };
  const bidPrice = (item) => item === 'cheap' ? { price: 11000, why: 'Referenz 10000 (+10 %)' } : null;
  const run = (shopping, st = state) => planMerchant([], st, undefined, shopping, { bidPrice }).filter((s) => s.kind === 'bid');
  const one = run([entry('cheap', 2, 'market', 'Markt: ab 10.000 Gold')]);
  assert.equal(one.length, 1);
  assert.deepEqual([one[0].item.name, one[0].price, one[0].quantity], ['cheap', 11000, 2]);
  assert.deepEqual(stepRequest(one[0]), { path: '/party-api/merchant/bid', body: { itemId: 'cheap', price: 11000, quantity: 2, minimumQuality: 0, useStandSlot: true, acceptHigherLevels: true } });
  assert.equal(run([entry('cheap', 2, 'market', 'WTB-Auftrag: 11.000 Gold')], { ...state, standBids: { cheap: { price: 11000, quantity: 2 } } }).length, 0, 'vorhandener Auftrag bleibt unberuehrt');
  assert.equal(run([entry('cheap', 2000, 'market', 'Markt: ab 10.000 Gold')]).length, 0, 'zu grosse Menge');
  assert.equal(run([entry('noref', 2, 'market', 'Markt: ab 10.000 Gold')]).length, 0, 'ohne Preisbezug kein Auftrag');
  assert.equal(run([entry('cheap', 1, 'market', 'Markt: Stufe +8 von X ab 600.000 Gold')]).length, 0, 'hoehere Stufen sind kein Grundteil-Auftrag');
  assert.equal(run([entry('cheap', 2, 'drop', 'Bat: 1 je 65 Kills')]).length, 0, 'nur wo der Markt der Weg ist');
});

test('Abheben fuer einen Slot bestaetigt die automatische Bank-Markierung (sonst HTTP 409 und der Auftrag haengt)', () => {
  const { stepRequest } = require('../../runtime/gear-plan/merchant.ts');
  const req = stepRequest({ kind: 'withdraw', character: 'M', target: 'H', item: { name: 'hhelmet', level: 0 }, pack: 'items0', slot: 0, why: 'x' });
  assert.equal(req.path, '/party-api/command');
  assert.equal(req.body.type, 'withdraw'); assert.equal(req.body.removeAutoBankMark, true);
});

test('Craft-Zutat aus dem Laden: fehlt nur sie, kauft der Haendler sie (damit der Craft moeglich wird)', () => {
  const { planMerchant, stepRequest } = require('../../runtime/gear-plan/merchant.ts');
  const entry = (over = {}) => ({ item: 'wingedboots', qty: 3, characters: ['E'], status: 'farm', hours: 1, maxLevel: 0, scrollHours: 0, craftNow: 0,
    needs: { shoes: 3, feather0: 60 }, route: { kind: 'craft', hours: 1, text: 't', uses: { feather0: 60 } }, ...over });
  const state = { merchantCharacter: 'M', characters: { M: { items: [] } }, standBids: {}, purchases: {} };
  const run = (shopping, st = state, shopSells = (i) => i === 'shoes') => planMerchant([], st, undefined, shopping, { shopSells }).filter((s) => s.kind === 'buy');
  const one = run([entry()]);
  assert.equal(one.length, 1); assert.deepEqual([one[0].item.name, one[0].count], ['shoes', 3]);
  assert.deepEqual(stepRequest(one[0]).body.type, 'buy-copy');
  assert.equal(run([entry({ route: { kind: 'craft', hours: 1, text: 't', uses: { feather0: 40 } } })]).length, 0, 'solange andere Zutaten fehlen, wird nichts gekauft');
  assert.equal(run([entry({ craftNow: 3 })]).length, 0, 'wenn alles da ist, wird gecraftet statt gekauft');
  assert.equal(run([entry()], { ...state, purchases: { M: [{ name: 'shoes' }] } }).length, 0, 'ein offener Kauf wird nicht doppelt ausgeloest');
  assert.equal(run([entry()], state, () => false).length, 0, 'nicht im Laden: kein Kauf');
});

test('Weit unter dem Getragenen: ein Drop-Teil beim Haendler wird trotzdem hochgezogen, ein Laden-Teil nicht', () => {
  const { planMerchant } = require('../../runtime/gear-plan/merchant.ts');
  const row = { character: 'EagleMage', slot: 'mainhand', status: 'upgrade', item: 'firestaff', level: 8, worn: { name: 'firestaff', level: 7 }, stock: { name: 'firestaff', level: 5, count: 1, where: 'M', slot: 4 }, steps: { kind: 'upgrade', feasible: true, copies: 1, scrollHours: 1 } };
  const state = { merchantCharacter: 'M', characters: { M: { items: [{ slot: 4, item: { name: 'firestaff', level: 5 } }] } }, upgrades: {}, autoUpgradeMarks: {} };
  const marks = (shopSells) => planMerchant([row], state, undefined, [], { shopSells }).filter((s) => s.kind === 'upgradeMark');
  assert.equal(marks((i) => i === 'shoes').length, 1);
  assert.equal(marks(() => true).length, 0);
});

// ---- Sicherheitsklassen (Phase A): sichere Teile bekommen ihr Offering als Pflicht ----
test('sicheres Teil: Offering-Regel ist Pflicht (required), normale bleiben optional',()=>{
 const r=row('R','mainhand','upgrade','dexearring',7,'Bank items0',{want:9,worn:{name:'dexearring',level:7},steps:{kind:'upgrade',copies:1,scrollHours:0,feasible:true}});
 const state=st({bankSnapshot:{packs:{items0:[null,{slot:1,item:{name:'dexearring',level:7}}]}}});
 const v=(risk)=>()=>({ok:true,offering:'offeringx',risk,sure:false,options:[],best:{chance:0.22,cost:2e9,offering:'offeringx'},limit:9e12,reason:''});
 const safe=planMerchant([r],state,v('safe'));
 assert.equal(safe[0].kind,'rule');assert.equal(safe[0].rule.required,true);assert.equal(stepCommand(safe[0]).rule.required,true);assert.match(safe[0].why,/sicher/);
 assert.equal(planMerchant([r],state,v('normal'))[0].rule.required,false);
 assert.equal(planMerchant([r],state,v(undefined))[0].rule.required,false);
});
test('sicheres Teil beim Compound: Pflicht-Offering je Stufe',()=>{
 const r=row('R','ring1','upgrade','dexearring',1,'Bank items0',{want:3,worn:{name:'dexearring',level:3},steps:{kind:'compound',copies:3,scrollHours:0,feasible:true}});
 const dec=()=>({ok:true,offering:'offeringp',risk:'safe',sure:true,options:[],best:{chance:0.97,cost:1e6,offering:'offeringp'},limit:9e9,reason:''});
 const s=planMerchant([r],st(),dec);
 assert.ok(s.filter(x=>x.kind==='rule').every(x=>x.rule.required===true));
});

test('WTB: die benoetigte Menge geht an die Preis-/Budgetpruefung', () => {
  const { planMerchant } = require('../../runtime/gear-plan/merchant.ts');
  const seen = [];
  const bidPrice = (item, qty) => { seen.push([item, qty]); return qty > 3 ? null : { price: 1000, why: 'x' }; };
  const entry = (qty) => ({ item: 'cheap', qty, characters: ['E'], status: 'farm', hours: 1, maxLevel: 0, scrollHours: 0, route: { kind: 'market', hours: 1, text: 'Markt: ab 900 Gold' } });
  const st = { merchantCharacter: 'M', characters: { M: { items: [] } }, standBids: {} };
  assert.equal(planMerchant([], st, undefined, [entry(2)], { bidPrice }).filter((x) => x.kind === 'bid').length, 1);
  assert.equal(planMerchant([], st, undefined, [entry(5)], { bidPrice }).filter((x) => x.kind === 'bid').length, 0);
  assert.deepEqual(seen, [['cheap', 2], ['cheap', 5]]);
});

test('Schritte, die Regeln/Markierungen umschreiben, warten auf einen freien Haendler (sonst bricht ein laufender Auftrag mit 409 ab)', () => {
  const { deferWhileMerchantWorks } = require('../../runtime/gear-plan/merchant.ts');
  const job = { id: 'j1', reason: 'deconstruction' };
  for (const kind of ['collect', 'upgradeRule', 'upgradeRuleUpdate', 'upgradeMark', 'compound', 'stat', 'keep', 'unsell']) {
    assert.equal(deferWhileMerchantWorks(kind, job), true, kind + ' muss warten');
    assert.equal(deferWhileMerchantWorks(kind, null), false, kind + ' darf bei freiem Haendler');
  }
  for (const kind of ['rule', 'bid', 'buy', 'give', 'withdraw', 'equip']) assert.equal(deferWhileMerchantWorks(kind, job), false, kind + ' aendert keine Markierungen');
});

test('Massen-Posten (viele Stueck, zaehe Drops): kleiner Dauer-Kaufauftrag fuer Verkaeufer, hoechstens ein paar gleichzeitig', () => {
  const { planMerchant } = require('../../runtime/gear-plan/merchant.ts');
  const entry = (item, qty, kind = 'drop', status = 'farm') => ({ item, qty, characters: ['E'], status, hours: qty / 20, maxLevel: 4, scrollHours: 0, route: { kind, hours: qty / 20, text: 'x' } });
  const massBid = (item, hoursPerPiece, qty) => item === 'noref' ? null : { price: 1000, why: 'Massen-Posten: Sichtung' };
  const run = (shopping, standBids = {}) => planMerchant([], { merchantCharacter: 'M', characters: { M: { items: [] } }, standBids }, undefined, shopping, { massBid }).filter((s) => s.kind === 'bid');
  const one = run([entry('dexearring', 1897)]);
  assert.equal(one.length, 1); assert.equal(one[0].quantity, 20); assert.equal(one[0].price, 1000); assert.match(one[0].why, /Massen/);
  assert.equal(run([entry('dexearring', 50)]).length, 0, 'unter 100 Stueck ist es kein Massen-Posten');
  assert.equal(run([entry('dexearring', 1897)], { dexearring: { price: 1, quantity: 5 } }).length, 0, 'vorhandener Auftrag bleibt');
  assert.equal(run([entry('noref', 1897)]).length, 0, 'ohne Beleg kein Auftrag');
  assert.equal(run([entry('dexearring', 1897, 'market')]).length, 0, 'wo der Markt schon der Weg ist, gilt die normale Regel');
  assert.equal(run([entry('dexearring', 1897, 'drop', 'slow')]).length, 1, 'auch zu langsame Posten (slow) sind genau die Kandidaten');
  assert.equal(run([entry('a', 1000), entry('b', 1000), entry('c', 1000), entry('d', 1000)]).length, 2, 'je Durchlauf hoechstens 2 neue');
  assert.equal(run([entry('a', 1000), entry('b', 1000)], { x: {}, y: {}, z: {}, w: {} }).length, 0, 'bei 4 offenen Auftraegen kein weiterer (Standplaetze sind knapp)');
});
