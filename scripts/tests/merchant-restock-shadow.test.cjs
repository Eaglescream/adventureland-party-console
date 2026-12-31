const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../../characters/shared.js'),'utf8');
function body(name){const a=source.indexOf('  async function '+name+'(');assert.ok(a>=0,name);const b=source.indexOf('\n  async function ',a+10);return source.slice(a,b);}
// A local `var request` hides the request() helper (esbuild renames it to request2) and the completion call throws "request2 is not a function".
test('merchantSelfRestock does not shadow the request helper',()=>{
 const text=body('merchantSelfRestock');
 assert.ok(/await request\("\/merchant\/complete"/.test(text));
 assert.equal(/\b(var|let|const)\s+request\b/.test(text),false);
});
