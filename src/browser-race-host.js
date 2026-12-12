import { createRace } from './race-engine.js';

export function createBrowserRaceHost(code,request,send,reject,failed) {
  let worker;
  try {
    worker=new Worker(new URL('./race-host-worker.js',import.meta.url),{type:'module'});
  } catch {
    const race=createRace(code,request.map,send,request.mode,request.seed);
    const timer=setInterval(()=>race.tick(),1000/30);
    return {
      add(player,protocol,playerId,profile) {
        if (!race.add(player,undefined,protocol,playerId,profile)) reject(player);
      },
      input:race.input, remove:race.remove,
      close(){clearInterval(timer);},
    };
  }

  // Only the simulation crosses the worker boundary. PeerJS and local-tab
  // transports keep their existing connections on the main thread.
  const ids=new Map(), players=new Map();
  let nextId=0;
  function remove(player) {
    const endpoint=ids.get(player);
    if (endpoint===undefined) return;
    ids.delete(player);
    players.delete(endpoint);
    worker.postMessage({type:'remove',endpoint});
  }
  worker.onmessage=({data})=>{
    for (const {endpoint,message,rejected} of data) {
      const player=players.get(endpoint);
      if (!player) continue;
      if (rejected) {
        remove(player);
        reject(player);
      } else send(player,message);
    }
  };
  worker.onerror=failed;
  worker.postMessage({type:'open',code,map:request.map,mode:request.mode,seed:request.seed});
  return {
    add(player,protocol,playerId,profile) {
      if (!ids.has(player)) {
        ids.set(player,nextId);
        players.set(nextId++,player);
      }
      worker.postMessage({type:'add',endpoint:ids.get(player),protocol,playerId,profile});
    },
    input(player,message) {
      const endpoint=ids.get(player);
      if (endpoint!==undefined) worker.postMessage({type:'input',endpoint,message});
    },
    remove,
    close(){worker.terminate();ids.clear();players.clear();},
  };
}
