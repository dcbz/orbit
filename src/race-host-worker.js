import { createRace } from './race-engine.js';

let race, timer;
const outgoing=[];

function flush() {
  if (outgoing.length) self.postMessage(outgoing.splice(0));
}

self.onmessage=({data})=>{
  const {type,endpoint}=data;
  if (type==='open') {
    clearInterval(timer);
    const {code,map,mode,seed}=data;
    race=createRace(code,map,(id,message)=>outgoing.push({endpoint:id,message}),mode,seed);
    timer=setInterval(()=>{race.tick();flush();},1000/30);
  } else if (type==='add') {
    const {protocol,playerId,profile}=data;
    if (!race.add(endpoint,undefined,protocol,playerId,profile)) outgoing.push({endpoint,rejected:true});
  } else if (type==='input') race.input(endpoint,data.message);
  else if (type==='remove') race.remove(endpoint);
  flush();
};
