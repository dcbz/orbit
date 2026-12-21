const sizes=[26,23,20,17,14,11,9];
const firstWarning=10, interval=14, warning=3, closing=5;
export const CUBE_HALF=sizes[0];
export const CUBE_BODY_CLEARANCE=.74;
export const CUBE_FRUIT_CLEARANCE=1.65;

export function cubeState(time) {
  const offset=time-firstWarning;
  const index=Math.max(0,Math.floor(offset/interval));
  if (index>=sizes.length-1) return {half:sizes.at(-1),phase:'final',left:0};
  const age=offset-index*interval;
  if (age<0) return {half:sizes[index],phase:'waiting',left:-age};
  if (age<warning) return {half:sizes[index],phase:'warning',left:warning-age};
  const next=sizes[index+1];
  if (age>=warning+closing) return {half:next,phase:index===sizes.length-2 ? 'final' : 'waiting',left:interval-age};
  const t=(age-warning)/closing;
  return {half:sizes[index]+(next-sizes[index])*t*t*(3-2*t),phase:'closing',left:warning+closing-age};
}

export function cubeClearance({x,y,z},half=CUBE_HALF) {
  return half-Math.max(Math.abs(x),Math.abs(y),Math.abs(z));
}

export function slideIntoCube(point,limit) {
  if (cubeClearance(point,limit)>=0) return false;
  point.x=Math.max(-limit,Math.min(limit,point.x));
  point.y=Math.max(-limit,Math.min(limit,point.y));
  point.z=Math.max(-limit,Math.min(limit,point.z));
  return true;
}

export function slideCubeTrail(trail,half) {
  const limit=half-CUBE_BODY_CLEARANCE;
  for (const point of trail) if (!point.tunnel) slideIntoCube(point,limit);
}

export function cubeOpening(slot,half=CUBE_HALF) {
  // Offset the lanes and split their heights to avoid a forced opening crash.
  const side=slot%2 ? -1 : 1, lane=(slot<2 ? -1 : 1)*Math.min(5,half*.29);
  return {x:lane*side,y:lane*.6,z:side*(half-4),yaw:side===1 ? 0 : Math.PI,runway:12};
}

export function cubeFruitSpot(half,items,players,ignore) {
  const limit=half-CUBE_FRUIT_CLEARANCE;
  let best,bestGap=-Infinity;
  for (let attempt=0;attempt<36;attempt++) {
    const sample=()=>limit*(2*Math.random()-1);
    const spot={x:sample(),y:sample(),z:sample()};
    let gap=Infinity;
    for (const {x,y,z} of players.values()) gap=Math.min(gap,Math.hypot(x-spot.x,y-spot.y,z-spot.z)-5);
    for (const other of items) if (other!==ignore)
      gap=Math.min(gap,Math.hypot(other.x-spot.x,other.y-spot.y,other.z-spot.z)-3);
    if (gap>=0) return spot;
    if (gap>bestGap) {best=spot;bestGap=gap;}
  }
  return best;
}
