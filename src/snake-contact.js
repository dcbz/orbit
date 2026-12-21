import { MAX_LENGTH, SEGMENT_SPACING } from "./race-rules.js";
import { PORTAL_TRAIL_SAMPLES } from "./portal-rules.js";

const headRadius = 0.48;
const sampleDistance = 0.32;
const maxSamples = Math.ceil((MAX_LENGTH * SEGMENT_SPACING + 1) / sampleDistance) + 2 + PORTAL_TRAIL_SAMPLES;
const clampUnit = t => Math.min(1, Math.max(0, t));
const point = p => ({ x: p.x, y: p.y, z: p.z });
const bodyEnd = length => 0.64 + (length - 1) * SEGMENT_SPACING;

// Trails are newest first. Keep enough history for growth, but only the visible
// arc of the current snake can collide. No trail data goes over the network.
export function seedTrail(p) {
  const dx = Math.sin(p.yaw) * Math.cos(p.pitch);
  const dy = Math.sin(p.pitch);
  const dz = -Math.cos(p.yaw) * Math.cos(p.pitch);
  p.previous = point(p);
  p.portalApproach=null;
  p.trail = Array.from({ length: maxSamples }, (_, i) => ({
    x: p.x - i * sampleDistance * dx,
    y: p.y - i * sampleDistance * dy,
    z: p.z - i * sampleDistance * dz,
  }));
}

export function recordTrail(p,tunnel=false) {
  const last = p.trail[0];
  if (Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) >= sampleDistance) {
    p.trail.unshift(tunnel ? { ...point(p), tunnel:true } : point(p));
    if (p.trail.length > maxSamples) p.trail.pop();
  }
}

// Closest approach of two line segments. Limits on the second segment trim
// the neck and tail at their exact arc distances.
export function segmentsTouch(a, b, c, d, lo, hi, radius) {
  const ux = b.x-a.x, uy = b.y-a.y, uz = b.z-a.z;
  const vx = d.x-c.x, vy = d.y-c.y, vz = d.z-c.z;
  const wx = a.x-c.x, wy = a.y-c.y, wz = a.z-c.z;
  const uu = ux*ux+uy*uy+uz*uz, vv = vx*vx+vy*vy+vz*vz;
  const uv = ux*vx+uy*vy+uz*vz, uw = ux*wx+uy*wy+uz*wz, vw = vx*wx+vy*wy+vz*wz;
  const det = uu*vv-uv*uv;
  let s = det > 1e-10 ? clampUnit((uv*vw-vv*uw)/det) : 0;
  const t = vv ? Math.max(lo, Math.min(hi, (uv*s+vw)/vv)) : 0;
  s = uu ? clampUnit((uv*t-uw)/uu) : 0;
  return (wx+s*ux-t*vx)**2 + (wy+s*uy-t*vy)**2 + (wz+s*uz-t*vz)**2 <= radius*radius;
}

export function tailHasPassed(head, trail, length, anchor) {
  const end = bodyEnd(length);
  let arc = 0, from = head;
  for (const to of trail) {
    if (!to.portalBreak) arc += Math.hypot(to.x-from.x,to.y-from.y,to.z-from.z);
    if (arc >= end) return true;
    if (to === anchor) return false;
    from = to;
  }
  return false;
}

export function blastHitsSnake(center, radius, head, trail, length) {
  if (Math.hypot(head.x-center.x,head.y-center.y,head.z-center.z) <= radius+headRadius) return true;
  const end = bodyEnd(length);
  let arc = 0, from = head;
  for (const to of trail) {
    const span = to.portalBreak ? 0 : Math.hypot(to.x-from.x,to.y-from.y,to.z-from.z);
    if (span) {
      const hi = Math.min(1,(end-arc)/span);
      const u = clampUnit((arc-.64)/(end-.64));
      const skin = .045+(.43-.04*u)*(1-u)**.58;
      if (segmentsTouch(center,center,from,to,0,hi,radius+skin)) return true;
      arc += span;
      if (arc >= end) break;
    }
    from = to;
  }
  return false;
}

function sweptHeadsTouch(fromA,a,fromB,b) {
  // Relative motion puts both heads at the same instant, including a crossing
  // between two simulation ticks.
  const x = fromA.x-fromB.x, y = fromA.y-fromB.y, z = fromA.z-fromB.z;
  const dx = a.x-b.x-x, dy = a.y-b.y-y, dz = a.z-b.z-z;
  const lengthSq = dx*dx+dy*dy+dz*dz;
  const t = lengthSq ? clampUnit(-(x*dx+y*dy+z*dz)/lengthSq) : 0;
  return (x+t*dx)**2 + (y+t*dy)**2 + (z+t*dz)**2 <= (2*headRadius)**2;
}

function headSpans(p) {
  if (!p.portalApproach) return [{from:p.previous,to:p,start:0,end:1}];
  const {from,to,fraction}=p.portalApproach;
  return [{from,to,start:0,end:fraction},{from:p.previous,to:p,start:fraction,end:1}];
}

function pointAt({from,to,start,end},time) {
  const t=end>start ? (time-start)/(end-start) : 0;
  return {x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t,z:from.z+(to.z-from.z)*t};
}

function headsTouch(a,b) {
  if (!a.portalApproach && !b.portalApproach) return sweptHeadsTouch(a.previous,a,b.previous,b);
  const spansB=headSpans(b);
  for (const u of headSpans(a)) for (const v of spansB) {
    const start=Math.max(u.start,v.start), end=Math.min(u.end,v.end);
    if (start<=end && sweptHeadsTouch(pointAt(u,start),pointAt(u,end),pointAt(v,start),pointAt(v,end))) return true;
  }
  return false;
}

function hitsBody(head, body) {
  const end = bodyEnd(body.length);
  const start = head === body ? 2 : 0.64;
  let arc = 0, from = body;
  for (const to of body.trail) {
    const span = to.portalBreak ? 0 : Math.hypot(to.x-from.x, to.y-from.y, to.z-from.z);
    const next = arc + span;
    if (span && next >= start) {
      const lo = Math.max(0, (start-arc)/span);
      const hi = Math.min(1, (end-arc)/span);
      const u = clampUnit((Math.max(start, arc)-0.64)/(end-0.64));
      const radius = headRadius + 0.045 + (0.43-0.04*u)*(1-u)**0.58;
      const entry=head.portalApproach;
      if (segmentsTouch(head.previous, head, from, to, lo, hi, radius)
        || (entry && segmentsTouch(entry.from,entry.to,from,to,lo,hi,radius))) return true;
    }
    if (next >= end) break;
    arc = next;
    from = to;
  }
  return false;
}

export function snakeContacts(players, selfCollision, attackers) {
  const hits = new Map();
  for (const p of players) {
    if (p.grace > 0) continue;
    for (const other of players) {
      if (other.grace > 0) continue;
      // Two snakes can share an exit. Resume contact between them after
      // both heads have cleared the other snake, including its trailing body.
      if (p.tunnelPartners?.has(other)) {
        if (!headsTouch(p,other) && !hitsBody(p,other) && !hitsBody(other,p)) {
          p.tunnelPartners.delete(other);
          other.tunnelPartners.delete(p);
        }
        continue;
      }
      if (p !== other && headsTouch(p, other)) {
        hits.set(p.slot, "head-on");
        attackers?.delete(p.slot);
        break;
      }
      if ((selfCollision || p !== other) && hitsBody(p, other)) {
        hits.set(p.slot, p === other ? "self" : "body");
        if (p === other) attackers?.delete(p.slot);
        else attackers?.set(p.slot,other.slot);
      }
    }
  }
  return hits;
}


// Rejoining clients need the visible trail if it is split at a gate or has
// been compressed by the cube walls.
export function portalTrailForReconnect(p,includeBody=false) {
  let from=p, arc=0, split=false;
  const path=[];
  for (const to of p.trail) {
    if (to.portalBreak) split=true;
    else arc+=Math.hypot(to.x-from.x,to.y-from.y,to.z-from.z);
    path.push([Math.round(to.x*100),Math.round(to.y*100),Math.round(to.z*100),
      ...(to.tunnel ? [null,1] : to.portalBreak ? [to.portalGates] : [])]);
    if (arc>bodyEnd(p.length)+.7) break;
    from=to;
  }
  return split || includeBody ? path : undefined;
}
