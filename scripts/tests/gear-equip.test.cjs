const {test}=require('node:test'),assert=require('node:assert/strict');
const {planEquips,safeToEquip,betterThanWorn}=require('../../runtime/gear-plan/equip.ts');
const row=(character,slot,where,name='coat',level=9,count=1)=>({character,slot,status:'have',item:name,level,stock:{name,level,count,where}});
test('Teil im eigenen Inventar wird angelegt, Teil in der Bank nur als Hinweis geholt',()=>{
 const a=planEquips([row('R','chest','R'),row('R','pants','Bank:items0','pants')]);
 assert.deepEqual(a.map(x=>[x.slot,x.kind]),[['chest','equip'],['pants','fetch']]);
});
test('ein Stueck fuellt nie zwei Slots, zwei Stueck beide',()=>{
 assert.equal(planEquips([row('R','ring1','R','dexearring',4),row('R','ring2','R','dexearring',4)]).length,1);
 assert.equal(planEquips([row('R','ring1','R','dexearring',4,2),row('R','ring2','R','dexearring',4,2)]).length,2);
});
test('nur Zeilen mit Status have werden beachtet',()=>{
 assert.equal(planEquips([{...row('R','chest','R'),status:'farm'},{...row('R','pants','R'),status:'upgrade',worn:{name:'coat',level:9}},{...row('R','belt','R'),status:'ok'}]).length,0);
});
test('Equip ist gesperrt bei Event, Cave, Tod oder unbekanntem Charakter',()=>{
 const st={characters:{A:{},B:{rip:true},C:{activeEvent:{}},D:{dungeon:{cave:{}}}}};
 assert.deepEqual(['A','B','C','D','X'].map(n=>safeToEquip(st,n)),[true,false,false,false,false]);
});

test('Tausch: Teil im Inventar, hoeher als das Getragene, wird angelegt; gleich hohes oder niedrigeres nicht',()=>{
 const mk=(wornLevel,stockLevel)=>({character:'R',slot:'mainhand',status:'upgrade',item:'d',level:9,worn:{name:'d',level:wornLevel},stock:{name:'d',level:stockLevel,count:1,where:'R'}});
 assert.deepEqual(planEquips([mk(7,8)]).map(a=>a.kind),['equip']);
 assert.equal(planEquips([mk(7,7)]).length,0);
 assert.equal(planEquips([mk(8,7)]).length,0);
});
test('Leerer Slot: Uebergangsteil wird angelegt bzw. geholt, auch wenn es nicht das geplante Teil ist',()=>{
 const base={character:'H',slot:'earring1',status:'farm',item:'cearring',level:3};
 const a=planEquips([{...base,interim:{name:'intearring',level:2,count:1,where:'H'}}]);
 assert.deepEqual(a.map(x=>[x.item,x.kind]),[['intearring','equip']]);
 assert.deepEqual(planEquips([{...base,interim:{name:'intearring',level:2,count:1,where:'EagleSell'}}]).map(x=>x.kind),['fetch']);
 assert.equal(planEquips([base]).length,0);
});
test('Compound-Ziel: leerer Slot wird gefuellt, belegter Slot nur bei hoeherer Stufe desselben Teils getauscht',()=>{
 const mk=(worn)=>({character:'R',slot:'ring1',status:'upgrade',item:'r',level:4,...(worn?{worn}:{}),steps:{kind:'compound'},stock:{name:'r',level:1,count:1,where:'R'}});
 assert.equal(planEquips([mk(null)]).length,1);assert.equal(planEquips([mk({name:'r',level:0})]).length,1);assert.equal(planEquips([mk({name:'r',level:1})]).length,0);
});

test('Waehrend eines Konvois oder in der Cave wird nichts angelegt, weil equip den Konvoi abbricht',()=>{
 const st={characters:{A:{},B:{moving:true}},activeConvoy:null};
 assert.equal(safeToEquip(st,'A',1e7),true);assert.equal(safeToEquip(st,'B',1e7),true);assert.equal(safeToEquip({characters:{C:{dungeon:{cave:true}}}},'C',1e7),false);
 assert.equal(safeToEquip({...st,activeConvoy:{epoch:1e7-60_000}},'A',1e7),false);
 assert.equal(safeToEquip({...st,activeConvoy:{epoch:1e7-25*60_000}},'A',1e7),true);
});
test('Das gewollte Teil hat Vorrang vor einem falschen Getragenen, egal welche Stufe (+0 Coat ersetzt getragenes +6 Wattire)',()=>{
 const mk=(wn,wl,sl)=>({character:'R',slot:'chest',status:'upgrade',item:'coat',level:9,worn:{name:wn,level:wl},stock:{name:'coat',level:sl,count:1,where:'R'}});
 assert.equal(planEquips([mk('wattire',6,0)]).length,1);
 assert.equal(planEquips([mk('wattire',6,6)]).length,1);
 assert.equal(planEquips([mk('wattire',0,0)]).length,1);
});

test('Compound-Teile: hoehere Stufe desselben Teils wird angelegt, gleiche oder niedrigere nicht',()=>{
 const mk=(wl,sl,sn='dexamulet')=>({character:'R',slot:'amulet',status:'upgrade',item:'dexamulet',level:4,worn:{name:'dexamulet',level:wl},steps:{kind:'compound'},stock:{name:sn,level:sl,count:1,where:'Bank'}});
 assert.equal(betterThanWorn(mk(2,3)),true);
 assert.equal(betterThanWorn(mk(3,3)),false);
 assert.equal(betterThanWorn(mk(3,2)),false);
 assert.equal(betterThanWorn(mk(2,3,'skullamulet')),true,'anderes (gewuenschtes) Teil beim Compound-Zweig: Vorrang');
});

test('Vorrang des gewollten Teils: falsches Getragenes wird ignoriert, Stufe zaehlt erst beim richtigen Teil', () => {
  const row = (wornName, wornLevel, stockLevel) => ({ character: 'M', slot: 'shoes', status: 'upgrade', item: 'wingedboots', level: 9, worn: { name: wornName, level: wornLevel }, stock: { name: 'wingedboots', level: stockLevel, count: 1, where: 'M' }, steps: { kind: 'upgrade', feasible: true } });
  assert.equal(betterThanWorn(row('shoes', 7, 0)), true, 'Winged Boots +0 ersetzen Shoes +7');
  assert.equal(betterThanWorn(row('wingedboots', 3, 3)), false, 'beim richtigen Teil nur hoehere Stufe');
  assert.equal(betterThanWorn(row('wingedboots', 3, 4)), true);
  assert.equal(betterThanWorn({ ...row('shoes', 7, 0), worn: undefined }), true, 'leerer Slot');
});
