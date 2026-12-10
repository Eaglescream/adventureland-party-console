const test=require('node:test'),assert=require('node:assert/strict');
const {reconcileQueue}=require('../../runtime/combat/queue.ts');
// Cave "Practice with Wooden Swords": Vey (cave_npc) steht bei 1 HP und kann nicht sterben. Kein Mitglied darf ihn
// angreifen (retentions eligible:false, 'no visible hostile'). Frueher blieb er als 'engaged' ewig an der Spitze der Queue,
// die Krabben dahinter wurden nie angegriffen und die Gruppe stand bis zum Ablauf des Laufs still.
const Z='zone_run_1';
const vey={id:'230045',mtype:'cave_npc',server:'EUI',map:Z,in:Z,x:1288,y:2085,state:'engaged',fighter:'H',startedAt:1000};
const crab={id:'230406',mtype:'cave_crab',map:Z,in:Z,x:1514,y:2082,hp:5775,max_hp:5775,target:'H'};
function members(now,retention){return ['H','M','R'].map(name=>({name,ctype:'priest',revision:1,status:{hp:100,x:1500,y:2080,server:'EUI',map:Z,in:Z,seenAt:now,
 groupedCombat:{protocol:4,observationAt:now,epoch:0,sightings:[vey],threats:[crab],evidence:[],candidates:[],retentions:retention?[{...vey,at:now,eligible:false,reason:'no visible hostile'}]:[]}}}));}
test('cave: ein Ziel, das kein Mitglied angreifen darf, blockiert die Queue nicht',()=>{
 let old={fights:[vey],queue:[vey],target:vey,evidence:[],deaths:[],claims:[]};
 const r=reconcileQueue(old,members(5000,true),'H',5000,'k');
 assert.equal(r.target.id,'230406',JSON.stringify(r.target));
 assert.ok(!r.fights.some(f=>f.id==='230045'));
 assert.equal(r.lostTargets.filter(t=>t.id==='230045').length,1);
});
test('cave: bleibt das Ziel angreifbar (eligible), behaelt es die Spitze',()=>{
 let old={fights:[vey],queue:[vey],target:vey,evidence:[],deaths:[],claims:[]};
 const m=members(5000,false);
 const r=reconcileQueue(old,m,'H',5000,'k');
 assert.equal(r.target.id,'230045');
});
test('cave: ein einzelnes Mitglied ohne Urteil reicht nicht zum Verwerfen',()=>{
 let old={fights:[vey],queue:[vey],target:vey,evidence:[],deaths:[],claims:[]};
 const m=members(5000,true);m[2].status.groupedCombat.retentions=[];
 assert.equal(reconcileQueue(old,m,'H',5000,'k').target.id,'230045');
});
test('cave: verworfenes Ziel kommt nicht durch spaetere Sichtung zurueck',()=>{
 let old={fights:[vey],queue:[vey],target:vey,evidence:[],deaths:[],claims:[]};
 old={...old,...reconcileQueue(old,members(5000,true),'H',5000,'k')};
 const r=reconcileQueue(old,members(5100,true),'H',5100,'k');
 assert.equal(r.target.id,'230406');assert.ok(!r.fights.some(f=>f.id==='230045'));
});
