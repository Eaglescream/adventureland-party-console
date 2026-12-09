import {buildCandidate,sourceFingerprint} from './builder.ts';
import type {ConsoleBuildController} from './controller.ts';

/** Polling works across Windows, Linux and network-mounted checkouts. */
export function startConsoleBuilder(root:string,controller:ConsoleBuildController):{dispose():Promise<void>}{
  // AL_BUILD_POLL_MS: Quell-Hash-Intervall (Standard 1000 ms). Im Dauerbetrieb ohne Entwicklung hoeher setzen, das Hashen aller Quelldateien kostet sonst dauerhaft CPU.
  const pollMs=Math.max(1000,Number(process.env.AL_BUILD_POLL_MS)||1000);
  let disposed=false,running=false,pending=true,last='',changedAt=Date.now()-1000;
  let task:Promise<void>=Promise.resolve();
  let buildAbort:AbortController|undefined;
  const initialized=(async()=>{
    const refs=await controller.store.references(),history=await controller.store.history();
    const known=history.find(candidate=>candidate.id===(refs.latest||refs.active));
    if(known){last=known.sourceHash;pending=false;}
  })();
  async function build():Promise<void>{
    running=true;pending=false;
    buildAbort=new AbortController();
    try{await controller.setBuildState({building:true});await buildCandidate(root,controller.store,buildAbort.signal);await controller.setBuildState({building:false});}
    catch(error){await controller.setBuildState({building:false,error:error instanceof Error?error.message:String(error)});}
    finally{running=false;}
  }
  async function poll():Promise<void>{
    if(disposed)return;
    try{await initialized;const hash=await sourceFingerprint(root);if(disposed)return;if(hash!==last){last=hash;pending=true;changedAt=Date.now();}
      if(pending&&!running&&Date.now()-changedAt>=1000){task=build();await task;}
    }catch(error){await controller.setBuildState({building:running,error:String(error)});}
    if(!disposed)timer=setTimeout(()=>{void poll();},pollMs);
  }
  let timer:ReturnType<typeof setTimeout>=setTimeout(()=>{void poll();},0);
  return {async dispose(){disposed=true;clearTimeout(timer);buildAbort?.abort();await task;}};
}
