import { LETTER_HUNTS } from './letter-hunt.js';
import { CLASSES } from './race-rules.js';

export const PROGRESS_KEY = "orbitSnakeProgress";

const starScores = [500,1000,2000];
export const ARENA_RATINGS = {
  reef: { scores:starScores, reward:"dive-kit" },
  crystal: { scores:starScores, reward:"cave-helmet" },
  garden: { scores:starScores, reward:"flower-crown" },
  ice: { scores:starScores, reward:"arctic-hood" },
  city: { scores:starScores, reward:"business-suit" },
};
const maps = Object.keys(ARENA_RATINGS);
const previousThreeStarScores = { reef:240, crystal:180, garden:270, ice:220 };
// Runs cleared under the original limits still unlock their pets.
const previousLetterLimits = { reef:38, crystal:48, garden:42, ice:40 };

export const COSMETICS = {
  "dive-kit": { name:"Dive Mask & Snorkel", theme:"reef" },
  "cave-helmet": { name:"Miner’s Helmet", theme:"crystal" },
  "flower-crown": { name:"Flower Crown", theme:"garden" },
  "arctic-hood": { name:"Arctic Parka Hood", theme:"ice" },
  "plasma-visor": { name:"Plasma Visor", theme:"crystal" },
  "blast-goggles": { name:"Blast Goggles", theme:"ice" },
  "pirate-hat": { name:"Pirate Tricorn & Patch", theme:"reef" },
  "top-hat": { name:"Top Hat & Monocle", theme:"crystal" },
  "business-suit": { name:"Executive Fedora & Tie", theme:"city" },
};

export const ACHIEVEMENTS = [
  { id:"first-burn", name:"First Burn", weapon:"beam", target:1 },
  { id:"plasma-hunter", name:"Plasma Hunter", weapon:"beam", target:10, reward:"plasma-visor" },
  { id:"first-blast", name:"First Blast", weapon:"bomb", target:1 },
  { id:"blast-specialist", name:"Blast Specialist", weapon:"bomb", target:10, reward:"blast-goggles" },
];
export const SOLO_SCORE_ACHIEVEMENT = { id:"high-society", name:"High Society", target:10000, reward:"top-hat" };
const classScoreTiers=[{rank:'Specialist',target:2000},{rank:'Master',target:5000}];
export const CLASS_SCORE_ACHIEVEMENTS=Object.fromEntries(CLASSES.map(({name,ability:{id}})=>[
  id,classScoreTiers.map(({rank,target})=>({id:`${id}-score-${target}`,name:`${name} ${rank}`,rank,target})),
]));
export const ALL_STAR_ACHIEVEMENT = { id:"grand-tour", name:"Grand Tour", target:maps.length, pet:"penguin" };
export const MULTIPLAYER_ACHIEVEMENT = { id:"pirate-captain", name:"Pirate Captain", target:10, reward:"pirate-hat" };

export const PETS = {
  octopus: { name:"Inky", species:"Baby octopus", theme:"reef" },
  "bat-pup": { name:"Echo", species:"Bat pup", theme:"crystal" },
  kitten: { name:"Marmalade", species:"Ginger kitten", theme:"city" },
  "seal-pup": { name:"Snowdrop", species:"Baby seal", theme:"ice" },
  owl: { name:"Hazel", species:"Baby owl", theme:"garden" },
  penguin: { name:"Pip", species:"Little penguin", theme:"ice" },
};
const previousHuntPets = { reef:"seal-pup", crystal:"kitten" };

const weapons = [...new Set(ACHIEVEMENTS.map(entry=>entry.weapon))];
const scoringClasses=Object.keys(CLASS_SCORE_ACHIEVEMENTS);
const bestSoloScore = data=>Math.max(...maps.map(map=>data.best[map]));
const threeStarCount = best=>maps.filter(map=>starsForScore(map,best[map])===3).length;
const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
const validSeries = value => typeof value==="string" && /^[a-f0-9]{16}$/.test(value);
export const validCosmetic = value => typeof value==="string" && Object.hasOwn(COSMETICS,value) ? value : null;
export const validPet = value => typeof value==="string" && Object.hasOwn(PETS,value) ? value : null;

export function starsForScore(map, score) {
  return Object.hasOwn(ARENA_RATINGS,map) ? ARENA_RATINGS[map].scores.filter(target=>score>=target).length : 0;
}

function unlocked(data, id) {
  if (id===null) return true;
  return maps.some(map=>ARENA_RATINGS[map].reward===id
    && (data.legacyHabitatRewards.includes(map) || starsForScore(map,data.best[map])===3))
    || ACHIEVEMENTS.some(achievement=>achievement.reward===id && data.defeats[achievement.weapon]>=achievement.target)
    || (id===SOLO_SCORE_ACHIEVEMENT.reward && bestSoloScore(data)>=SOLO_SCORE_ACHIEVEMENT.target)
    || (id===MULTIPLAYER_ACHIEVEMENT.reward && data.knockouts>=MULTIPLAYER_ACHIEVEMENT.target);
}

function petUnlocked(data, id) {
  if (id===ALL_STAR_ACHIEVEMENT.pet) return data.grandTourEarned;
  return id===null || data.legacyHuntPets.includes(id) || maps.some(map=>LETTER_HUNTS[map].pet===id && data.letterTimes[map]>0);
}

function normalize(raw) {
  const best=Object.fromEntries(maps.map(map=>[map,count(raw?.best?.[map])]));
  const savedRewards=raw?.legacyHabitatRewards;
  // Older saves tracked earned gear through their personal bests alone.
  const legacyHabitatRewards=maps.filter(map=>Array.isArray(savedRewards)
    ? savedRewards.includes(map) : best[map]>=(previousThreeStarScores[map] ?? Infinity));
  const letterTimes=Object.fromEntries(maps.map(map=>{
    const time=count(raw?.letterTimes?.[map]);
    const limit=Math.max(previousLetterLimits[map] ?? 0,LETTER_HUNTS[map].time);
    return [map,time<=limit*1000 ? time : 0];
  }));
  // Earlier Reef and Cavern clears keep the pets awarded at the time.
  const savedPets=raw?.legacyHuntPets;
  const legacyHuntPets=Object.entries(previousHuntPets)
    .filter(([map,pet])=>Array.isArray(savedPets) ? savedPets.includes(pet) : letterTimes[map]>0)
    .map(([,pet])=>pet);
  // Garden clears already awarded Marmalade before the city opened.
  const gardenKitten=raw?.gardenKitten===undefined ? letterTimes.garden>0 : raw.gardenKitten===true;
  if (gardenKitten && !legacyHuntPets.includes("kitten")) legacyHuntPets.push("kitten");
  const data = {
    best,
    classBest:Object.fromEntries(scoringClasses.map(id=>[id,count(raw?.classBest?.[id])])),
    legacyHabitatRewards,
    defeats:Object.fromEntries(weapons.map(weapon=>[weapon,count(raw?.defeats?.[weapon])])),
    knockouts:count(raw?.knockouts),
    knockoutClaims:Object.fromEntries(Object.entries(raw?.knockoutClaims ?? {})
      .filter(([series,total])=>validSeries(series) && count(total)).slice(-64)),
    letterTimes,
    legacyHuntPets,
    gardenKitten,
    grandTourEarned:raw?.grandTourEarned===true || threeStarCount(best)===ALL_STAR_ACHIEVEMENT.target,
    equipped:validCosmetic(raw?.equipped),
    equippedPet:validPet(raw?.equippedPet),
  };
  if (!unlocked(data,data.equipped)) data.equipped=null;
  if (!petUnlocked(data,data.equippedPet)) data.equippedPet=null;
  return data;
}

export function createProgression(storage) {
  let data = normalize(null);
  let persistent = true;
  function reload() {
    if (!persistent) return;
    try {
      const saved=storage?.getItem(PROGRESS_KEY);
      if (saved!==null && saved!==undefined) data=normalize(JSON.parse(saved));
    } catch {} // The current session can still earn and equip gear.
  }
  function save() {
    try { storage?.setItem(PROGRESS_KEY,JSON.stringify(data)); } catch { persistent=false; }
  }
  reload();
  return {
    reload,
    get equipped() { return data.equipped; },
    get equippedPet() { return data.equippedPet; },
    letterTime:map=>Object.hasOwn(data.letterTimes,map) ? data.letterTimes[map] : 0,
    isPetUnlocked:id=>petUnlocked(data,id),
    best:map=>Object.hasOwn(data.best,map) ? data.best[map] : 0,
    bestForClass:id=>Object.hasOwn(data.classBest,id) ? data.classBest[id] : 0,
    get soloBest() { return bestSoloScore(data); },
    get threeStarHabitats() { return threeStarCount(data.best); },
    defeats:weapon=>Object.hasOwn(data.defeats,weapon) ? data.defeats[weapon] : 0,
    get knockouts() { return data.knockouts; },
    stars:map=>starsForScore(map,data.best[map]),
    isUnlocked:id=>id===null || !!validCosmetic(id) && unlocked(data,id),
    equip(id) {
      reload();
      if (id!==null && (!validCosmetic(id) || !unlocked(data,id))) return false;
      data.equipped=id;
      save();
      return true;
    },
    equipPet(id) {
      reload();
      if (!petUnlocked(data,id)) return false;
      data.equippedPet=id;
      save();
      return true;
    },
    equipLook(gear,pet) {
      reload();
      if (!unlocked(data,gear) || !petUnlocked(data,pet)) return false;
      data.equipped=gear;
      data.equippedPet=pet;
      save();
      return true;
    },
    recordLetterHunt(map,time) {
      if (!Object.hasOwn(LETTER_HUNTS,map) || !count(time) || time>LETTER_HUNTS[map].time*1000) return null;
      reload();
      if (data.letterTimes[map] && data.letterTimes[map]<=time) return null;
      const {pet}=LETTER_HUNTS[map];
      const unlocked=petUnlocked(data,pet);
      data.letterTimes[map]=time;
      save();
      return {pet:unlocked ? null : pet};
    },
    recordScore(map, score, classId) {
      if (!Object.hasOwn(ARENA_RATINGS,map) || !count(score)) return null;
      reload();
      const before=data.best[map];
      const classBefore=data.classBest[classId];
      const improvesClass=Object.hasOwn(data.classBest,classId) && score>classBefore;
      if (score<=before && !improvesClass) return null;
      const achievement=score>=SOLO_SCORE_ACHIEVEMENT.target && bestSoloScore(data)<SOLO_SCORE_ACHIEVEMENT.target
        ? SOLO_SCORE_ACHIEVEMENT : null;
      data.best[map]=Math.max(before,score);
      const stars=starsForScore(map,data.best[map]), previousStars=starsForScore(map,before);
      const pet=!data.grandTourEarned && stars===3 && previousStars<3
        && threeStarCount(data.best)===ALL_STAR_ACHIEVEMENT.target ? ALL_STAR_ACHIEVEMENT.pet : null;
      if (pet) data.grandTourEarned=true;
      const classAchievements=improvesClass ? CLASS_SCORE_ACHIEVEMENTS[classId]
        .filter(({target})=>classBefore<target && score>=target) : [];
      if (improvesClass) data.classBest[classId]=score;
      save();
      const rating=stars!==previousStars
        ? { stars, reward:stars===3 && !data.legacyHabitatRewards.includes(map) ? ARENA_RATINGS[map].reward : null }
        : null;
      if (!achievement && !pet && !classAchievements.length) return rating;
      return {...rating,...(achievement && {achievement}),...(pet && {pet}),
        ...(classAchievements.length && {classAchievements})};
    },
    recordDefeats(weapon, amount=1) {
      if (!weapons.includes(weapon) || !count(amount)) return [];
      reload();
      const before=data.defeats[weapon];
      const after=Math.min(Number.MAX_SAFE_INTEGER,before+amount);
      data.defeats[weapon]=after;
      save();
      return ACHIEVEMENTS.filter(achievement=>achievement.weapon===weapon
        && before<achievement.target && after>=achievement.target);
    },
    recordKnockouts(series,total) {
      if (!validSeries(series) || !count(total) || total<=(data.knockoutClaims[series] ?? 0)) return null;
      reload();
      const added=total-(data.knockoutClaims[series] ?? 0);
      if (added<=0) return null;
      const before=data.knockouts;
      data.knockouts=Math.min(Number.MAX_SAFE_INTEGER,before+added);
      // Snapshots repeat a seat's total, including after reconnect. Save the
      // latest total credited for each recently played seat alongside the award.
      delete data.knockoutClaims[series];
      data.knockoutClaims[series]=total;
      const claims=Object.keys(data.knockoutClaims);
      if (claims.length>64) delete data.knockoutClaims[claims[0]];
      save();
      return before<MULTIPLAYER_ACHIEVEMENT.target && data.knockouts>=MULTIPLAYER_ACHIEVEMENT.target
        ? MULTIPLAYER_ACHIEVEMENT : null;
    },
  };
}
