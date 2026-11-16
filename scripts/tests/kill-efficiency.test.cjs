const {test}=require('node:test'),assert=require('node:assert/strict');
const {spawnTable,limitPerMin,efficiencyRows,summarize}=require('../../runtime/gear-plan/efficiency.ts');
const {killDeltas,movesFrom}=require('../../tools/eagle/efficiency-service.ts');
const G={monsters:{goo:{respawn:1},bat:{respawn:12},osnake:{respawn:60},boss:{respawn:-1}},maps:{main:{monsters:[{type:'goo',count:9},{type:'bat',count:3},{type:'bat',count:5}]},cave:{monsters:[{type:'bat',count:28}]},halloween:{monsters:[{type:'osnake',count:4},{type:'osnake',count:4}]},inst:{instance:true,monsters:[{type:'goo',count:99}]},x:{monsters:[{type:'boss',count:1}]}}};
test('Spawn-Tabelle summiert Eintraege je Karte, ueberspringt Instanzen; Obergrenze = Spawns*60/Respawn',()=>{
 const t=spawnTable(G);assert.equal(t.bat.maps.main,8);assert.equal(t.bat.maps.cave,28);assert.equal(t.goo.maps.inst,undefined);
 assert.deepEqual({...limitPerMin(t,'bat','main')},{perMin:40,map:'main',spawns:8});
 assert.equal(limitPerMin(t,'bat').map,'cave');assert.equal(limitPerMin(t,'bat').perMin,140);assert.equal(limitPerMin(t,'osnake').perMin,8);
 assert.equal(limitPerMin(t,'boss'),null);assert.equal(limitPerMin(t,'unbekannt'),null);
 assert.equal(limitPerMin(t,'bat','nirgendwo').map,'cave','unbekannte Karte: beste');
});
test('Zeilen: Kills/min und Prozent der Obergrenze auf der aktuellen Karte; wenige Kills werden ausgelassen',()=>{
 const t=spawnTable(G);const rows=efficiencyRows(t,{at:1,seconds:300,map:'main',mode:'default',ctx:'farm:auto',party:['Heal'],kills:{bat:100,goo:2,osnake:3.0},metricKills:{bat:98}});
 assert.equal(rows.length,1);const r=rows[0];assert.equal(r.monster,'bat');assert.equal(r.perMin,20);assert.equal(r.limitPerMin,40);assert.equal(r.pct,50);assert.equal(r.bestMapLimit,140);assert.equal(r.metricKills,98);
});
test('Zusammenfassung je Monster und Modus, nach Zeit gewichtet; Fenster vor sinceMs zaehlen nicht',()=>{
 const t=spawnTable(G);const mk=(at,mode,kills)=>({at,seconds:300,map:'main',mode,ctx:'x',party:[],rows:efficiencyRows(t,{at,seconds:300,map:'main',mode,ctx:'x',party:[],kills:{bat:kills}})});
 const s=summarize([mk(10,'scatter',100),mk(20,'scatter',50),mk(30,'default',200),mk(1,'default',999)],5);
 const sc=s.find(x=>x.mode==='scatter'),df=s.find(x=>x.mode==='default');
 assert.equal(sc.kills,150);assert.equal(sc.perMin,15);assert.equal(sc.pct,38);assert.equal(df.kills,200);assert.equal(df.samples,1);
});
test('Zaehler-Deltas: nur positive, erste Messung liefert nichts, Neustart (Zaehler faellt) zaehlt nicht',()=>{
 const st=(a,b)=>({characters:{EagleHeal:{monsterAchievementKills:a},EagleRogue:{monsterAchievementKills:b}}});
 let r=killDeltas({},st({bat:10},{bat:5}),['EagleHeal','EagleRogue']);assert.deepEqual({...r.kills},{});
 r=killDeltas(r.next,st({bat:30,goo:4},{bat:45}),['EagleHeal','EagleRogue']);assert.equal(r.kills.bat,60);assert.equal(r.kills.goo,4);
 r=killDeltas(r.next,st({bat:2},{bat:1}),['EagleHeal','EagleRogue']);assert.equal(r.kills.bat,undefined);
});
test('Bewegungs-Zusammenfassung: Gesamtstrecke und haeufigste Regel je Charakter',()=>{
 const m=movesFrom({characters:{EagleMage:{combatMoves:{stats:{'a < b':{dist:100},'c < d':{dist:300}}}},EagleHeal:{}}},['EagleMage','EagleHeal']);
 assert.deepEqual({...m.Mage},{dist:400,top:'c < d'});assert.equal(m.Heal,undefined);
});
