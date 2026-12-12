// Drop a tier quickly under sustained load, and require several smooth
// windows before restoring it so resizing cannot oscillate every second.
export function createRenderQuality(tiers) {
  let level=0, elapsed=0, frames=0, headroom=0;
  return function sample(delta,playing) {
    if (!playing || delta>=1) {
      elapsed=frames=headroom=0;
      return level;
    }
    if (delta<=0) return level;
    elapsed+=delta;
    frames++;
    if (elapsed<.85 || frames<3) return level;
    const average=elapsed/frames;
    headroom=average<.022 ? headroom+elapsed : 0;
    if (average>.034 && level<tiers-1) level++;
    else if (headroom>=3.4 && level>0) {
      level--;
      headroom=0;
    }
    elapsed=frames=0;
    return level;
  };
}
