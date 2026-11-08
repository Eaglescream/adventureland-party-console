const {test}=require('node:test'),assert=require('node:assert/strict');
const {decideJobs,inFlight,RETRY_AFTER_MS,MAX_RELAPSES}=require('../../runtime/gear-plan/jobs.ts');
const M=60_000;
test('Neuer Schritt wird gesendet, derselbe nicht noch einmal waehrend er laeuft',()=>{
 let d=decideJobs({}, [{key:'a'}], 0);assert.deepEqual(d.send,['a']);
 for(let t=2*M;t<=10*M;t+=2*M){d=decideJobs(d.book,[{key:'a'}],t);assert.deepEqual(d.send,[]);}
});
test('Nach der Frist einmal wiederholen, danach haengend melden und pausieren',()=>{
 let d=decideJobs({}, [{key:'a'}], 0);let t=0;
  const run=(until)=>{let sent=[];while(t<until){t+=2*M;d=decideJobs(d.book,[{key:'a'}],t);sent.push(...d.send);}return sent;};
 assert.deepEqual(run(14*M),[]);
 assert.deepEqual(run(18*M),['a']);
 assert.deepEqual(run(40*M),[]);assert.equal(d.book.a.stuck!==undefined,true);
 assert.deepEqual(run(80*M),[]);
});
test('Verschwindet der Schritt (Fortschritt) und kommt spaeter wieder, wird er sofort gesendet; zu viele Rueckfaelle = haengend',()=>{
 let d=decideJobs({}, [{key:'w'}], 0);let t=0;
 for(let r=0;r<MAX_RELAPSES;r++){
  t+=2*M;d=decideJobs(d.book,[],t);t+=10*M;
  d=decideJobs(d.book,[{key:'w'}],t);
  if(r<MAX_RELAPSES-1)assert.deepEqual(d.send,['w']);else{assert.deepEqual(d.send,[]);assert.equal(d.stuck.length,1);assert.match(d.stuck[0].reason,/kehrt immer wieder/);}
 }
});
test('Auto-Equip erkennt eine laufende Uebergabe',()=>{
 const d=decideJobs({}, [{key:'g',meta:{kind:'give',target:'R',item:'coat'}}], 0);
 assert.equal(inFlight(d.book,'give','R','coat',5*M),true);
 assert.equal(inFlight(d.book,'give','R','coat',30*M),false);
 assert.equal(inFlight(d.book,'give','H','coat',5*M),false);
});
