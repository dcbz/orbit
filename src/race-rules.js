export const GOAL = 100;
// The golden starfruit. It is a fruit kind, not an EFFECTS power, so clients can
// look up its model the same way they look up apple/pear/mandarin, and it pays
// STAR_BONUS on top of the fruit's base in solo and in a room alike.
export const STAR = "star";
export const STAR_BONUS = 25;
export const EFFECTS = {
  magnet: { name: "Fruit magnet", duration: 10, color: 0x64e0ff },
  double: { name: "Double harvest", duration: 8, color: 0xffbf52 },
};
export const RACERS = [
  { name: "Jade", color: 0x9af1af },
  { name: "Amber", color: 0xffbd6c },
  { name: "Iris", color: 0xc4a0ff },
  { name: "Lagoon", color: 0x85dfff },
];
// Selectable skins, shared by solo and multiplayer: index 0 keeps the classic
// vertex-colored scales, index n>0 wears RACERS[n-1]'s tint. skinHex gives a
// representative color for collars, lamps, and swatches (classic is its own
// dorsal green, close to Jade but textured rather than flat).
export const SKINS = [null, ...RACERS];
export const CLASSIC_COLOR = 0x6ad4a2;
export const skinHex = skin => skin ? RACERS[skin - 1]?.color ?? CLASSIC_COLOR : CLASSIC_COLOR;
// Snake classes: a passive stat profile plus one active ability. Stats
// multiply the game's baseline numbers; ability ids are read by the online
// simulators, so keep them stable. Some fire on a press and others run while held.
export const BOMB = { fuse: 5, cooldown: 10, radius: 6, segments: 8, points: 20, minimumLength: 5 };
export const CLASSES = [
  { name: "Boost", blurb: "Move 50% faster to reach fruit first or pull away from rivals.", speed: 1, turn: 1, catch: 1, penalty: 1,
    ability: { id: "boost", name: "Boost", hold: true, key: "shift", mult: 1.5, drain: 2.2, points: 5, min: 6, text: "Hold to boost. Spends length, plus points in solo and Harvest Race." },
    passive: { id: "chain", name: "Chain Pay", score: 1, length: 1 / 3, text: "Earn 1 bonus point and a third of a segment per fruit in your chain." } },
  // Beam is the offensive kit: a burning line ahead of the head, aimed by
  // steering - and steering is exactly what it takes away while it fires. It
  // burns its own fuel twice as hard as a surge does, but anything held on the
  // line pays 5/3 of that, and half of what comes off sticks to the caster.
  // And the floor is the threat: a rival drained down to six segments is finished
  // where they stand, which is the whole reason to point this at somebody.
  // Cinders is the rest of the loop: the part that does not come back to you
  // condenses into a starfruit on the spot, so a good burn leaves something to
  // chase instead of vanishing into arithmetic. One star may be live at a time,
  // in a room and in solo alike - there the cooked critter leaves one behind,
  // unless the field is already holding a star for someone else to find.
  { name: "Beam", blurb: "Stun enemies with plasma or steal segments from rivals.", speed: 1, turn: 1, catch: 1, penalty: 1,
    ability: { id: "beam", name: "Beam", hold: true, key: "shift", range: 14, width: .62, turn: .25, drain: 4.4, points: 5, min: 6, floor: 6, prey: 5 / 3, keep: .5, finish: 1, text: "Hold to fire. Turning slows, and firing costs length plus points in solo and Harvest Race." },
    passive: { id: "cinders", name: "Cinders", star: 8, text: "Reveal a starfruit by defeating a solo enemy or draining 8 rival segments." } },
  { name: "Bomber", blurb: "Mark your position for a bomb that arms when your tail passes.", speed: 1, turn: 1, catch: 1, penalty: 1,
    ability: { id: "bomb", name: "Bomb", hold: false, key: "shift", text: `${BOMB.fuse}s fuse, ${BOMB.cooldown}s cooldown. The blast defeats enemies and takes up to ${BOMB.segments} segments and ${BOMB.points} points from any snake it hits.` } },
  { name: "Riftwalker", blurb: "Create shortcuts through the arena with linked portals.", speed: 1, turn: 1, catch: 1, penalty: 1,
    ability: { id: "portal", name: "Portal", hold: false, key: "shift", text: "Fire at two surfaces to link them. Fly into either portal to exit through the other." } },
];
export const classAt = i => CLASSES[Number.isInteger(i) && i >= 0 && i < CLASSES.length ? i : 0];
// Give pickups a little clearance around the visible head and fruit.
export const FRUIT_CATCH_RADIUS = 1.5;
export const MAGNET_PULL = 7.5;
export function reward(base, effect) {
  return effect === "double" ? base * 2 : base;
}

// Shoals sit below the racing lanes. The same dimensions drive scenery and collision.
export const SHOALS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i * Math.PI) / 6,
    radius = i % 2 ? 27 : 21;
  return {
    x: radius * Math.cos(angle),
    z: radius * Math.sin(angle),
    height: 4 + (i % 3),
    radius: 1.65,
  };
});
export function touchesShoal(p, margin) {
  return SHOALS.some(
    (s) =>
      p.y < -13 + s.height + margin &&
      Math.hypot(p.x - s.x, p.z - s.z) < s.radius + margin,
  );
}

export const SEGMENT_SPACING = 0.62;
// Single growth knob: every buffer (body rings, trail history, collision
// samples) derives from this, so raising it stays consistent everywhere.
// 240 segments ~ 148 m of body - enough to loop the arena's heart once or
// twice while a dive-in spiral always stays escapable (body diameter 0.86 m
// sets the tightest legal coil), and the Deathsnake length tiebreaker stays
// meaningful for quarter-hour sieges.
export const MAX_LENGTH = 240;
export const MODE_NAMES = { harvest: "Harvest Race", deathsnake: "Deathsnake" };
export function spawnYaw(slot, mode, map) {
  const offset = map === "garden" ? 1.25 : mode === "deathsnake" ? Math.PI / 6 : 0;
  return -slot * Math.PI / 2 + offset;
}
export function roundLength(mode, catches, ticks) {
  return Math.min(MAX_LENGTH, mode === "deathsnake"
    ? 5 + catches * 4 + Math.floor(ticks / 120)
    : 5 + catches * 2);
}
