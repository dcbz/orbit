import test from "node:test";
import assert from "node:assert/strict";
import { ACHIEVEMENTS, ALL_STAR_ACHIEVEMENT, ARENA_RATINGS, CLASS_SCORE_ACHIEVEMENTS, MULTIPLAYER_ACHIEVEMENT, PROGRESS_KEY,
  SOLO_SCORE_ACHIEVEMENT, createProgression, starsForScore } from "../src/progression.js";
import { createRace } from "../src/race-engine.js";

function memoryStorage(initial) {
  const saved=new Map(initial);
  return { getItem:key=>saved.get(key) ?? null, setItem:(key,value)=>saved.set(key,value) };
}

test("a personal best earns each habitat's stars and unlocks only its own three-star gear",()=>{
  const storage=memoryStorage();
  const progress=createProgression(storage);
  const { scores,reward }=ARENA_RATINGS.reef;
  assert.equal(progress.equip(reward),false);
  assert.equal(progress.recordScore("reef",scores[0]-1),null);
  assert.deepEqual(progress.recordScore("reef",scores[0]),{ stars:1,reward:null });
  assert.deepEqual(progress.recordScore("reef",scores[1]),{ stars:2,reward:null });
  assert.equal(progress.isUnlocked(reward),false);
  assert.deepEqual(progress.recordScore("reef",scores[2]),{ stars:3,reward });
  assert.equal(progress.recordScore("reef",scores[0]),null);
  assert.equal(progress.equip(reward),true);
  const reloaded=createProgression(storage);
  assert.equal(reloaded.best("reef"),scores[2]);
  assert.equal(reloaded.stars("reef"),3);
  assert.equal(reloaded.stars("ice"),0);
  assert.equal(reloaded.equipped,reward);
  assert.equal(reloaded.equip(ARENA_RATINGS.ice.reward),false);
  assert.equal(reloaded.equip(null),true);
});

test("every habitat rates solo runs at 500, 1,000, and 2,000 points",()=>{
  for (const map of Object.keys(ARENA_RATINGS)) {
    assert.deepEqual([499,500,999,1000,1999,2000].map(score=>starsForScore(map,score)),[0,1,1,2,2,3]);
  }
});

test("class milestones use a single-run best across habitats and award each tier once",()=>{
  const storage=memoryStorage([[PROGRESS_KEY,JSON.stringify({best:{reef:8500}})]]);
  const progress=createProgression(storage);
  for (const [id,milestones] of Object.entries(CLASS_SCORE_ACHIEVEMENTS)) {
    const [specialist,master]=milestones;
    assert.deepEqual(milestones.map(({target})=>target),[2000,5000]);
    assert.equal(progress.bestForClass(id),0);
    assert.equal(progress.recordScore('reef',1999,id),null);
    assert.equal(progress.bestForClass(id),1999);
    assert.deepEqual(progress.recordScore('reef',2000,id),{classAchievements:[specialist]});
    assert.equal(progress.recordScore('reef',2000,id),null);
    const result=progress.recordScore('city',5000,id);
    assert.deepEqual(result.classAchievements,[master]);
    assert.equal(progress.recordScore('reef',4900,id),null);
  }
  const saved=createProgression(storage);
  assert.deepEqual(Object.keys(CLASS_SCORE_ACHIEVEMENTS).map(saved.bestForClass),[5000,5000,5000,5000]);
  assert.equal(saved.best('reef'),8500);
});

test("class scoring can unlock both tiers together without changing classless records",()=>{
  const progress=createProgression(memoryStorage());
  assert.deepEqual(progress.recordScore('reef',5100,'portal'),{
    stars:3,reward:'dive-kit',classAchievements:CLASS_SCORE_ACHIEVEMENTS.portal,
  });
  assert.equal(progress.bestForClass('boost'),0);
  assert.equal(progress.recordScore('unknown',9000,'beam'),null);
  assert.equal(progress.recordScore('reef',-400,'beam'),null);
  assert.deepEqual(progress.recordScore('city',6400,'__proto__'),{stars:3,reward:'business-suit'});
  assert.equal(progress.bestForClass('__proto__'),0);
  assert.equal(progress.bestForClass('beam'),0);
});

test("a wardrobe look saves both slots together and rejects a locked preview",()=>{
  const storage=memoryStorage(), progress=createProgression(storage);
  progress.recordScore('reef',2000);
  progress.recordLetterHunt('city',12000);
  assert.equal(progress.equipLook('dive-kit','kitten'),true);
  assert.equal(progress.equipLook(null,'penguin'),false);
  assert.equal(progress.equipLook('arctic-hood',null),false);
  const saved=createProgression(storage);
  assert.deepEqual([saved.equipped,saved.equippedPet],['dive-kit','kitten']);
  assert.equal(saved.equipLook(null,null),true);
  assert.deepEqual([saved.equipped,saved.equippedPet],[null,null]);
});

test("High Society counts one solo score, awards the hat once, and keeps it across reloads",()=>{
  const storage=memoryStorage([["orbitSnakeBest","12000"]]);
  const progress=createProgression(storage);
  const {reward}=SOLO_SCORE_ACHIEVEMENT;
  assert.equal(progress.soloBest,0);
  assert.equal(progress.equip(reward),false);
  progress.recordScore("reef",9999);
  progress.recordScore("crystal",9500);
  assert.equal(progress.soloBest,9999);
  assert.equal(progress.isUnlocked(reward),false);
  assert.deepEqual(progress.recordScore("reef",10000),{achievement:SOLO_SCORE_ACHIEVEMENT});
  assert.equal(progress.soloBest,10000);
  assert.equal(progress.recordScore("reef",10050),null);
  assert.deepEqual(progress.recordScore("garden",11000),{stars:3,reward:"flower-crown"});
  assert.equal(progress.equip(reward),true);
  const reloaded=createProgression(storage);
  assert.equal(reloaded.equipped,reward);
  assert.equal(reloaded.soloBest,11000);
});

test("any habitat can award High Society alongside its own stars and saved solo bests qualify",()=>{
  for (const [map,{reward}] of Object.entries(ARENA_RATINGS)) {
    const fresh=createProgression(memoryStorage());
    assert.deepEqual(fresh.recordScore(map,10005),{stars:3,reward,achievement:SOLO_SCORE_ACHIEVEMENT});
    const existing=createProgression(memoryStorage([[PROGRESS_KEY,JSON.stringify({best:{[map]:10005}})]]));
    assert.equal(existing.equip(SOLO_SCORE_ACHIEVEMENT.reward),true);
    assert.equal(existing.recordScore(map,11100),null);
  }
});

test("Grand Tour unlocks Pip once all solo habitats reach three stars",()=>{
  const storage=memoryStorage();
  const progress=createProgression(storage);
  const {pet,target}=ALL_STAR_ACHIEVEMENT;
  const maps=Object.keys(ARENA_RATINGS);
  const last=maps.pop(), {scores,reward}=ARENA_RATINGS[last];
  for (const map of maps) progress.recordScore(map,ARENA_RATINGS[map].scores[2]);
  assert.equal(progress.threeStarHabitats,target-1);
  progress.recordScore(last,scores[2]-1);
  progress.recordKnockouts("0123456789abcdef",12);
  assert.equal(progress.equipPet(pet),false);
  assert.deepEqual(progress.recordScore(last,10000),{stars:3,reward,pet,achievement:SOLO_SCORE_ACHIEVEMENT});
  assert.equal(progress.threeStarHabitats,target);
  assert.equal(progress.recordScore(last,10200),null);
  assert.equal(progress.equipPet(pet),true);
  assert.equal(progress.equip("dive-kit"),true);
  const saved=createProgression(storage);
  assert.equal(saved.equippedPet,pet);
  assert.equal(saved.equipped,"dive-kit");
});

test("Grand Tour credits saved three-star scores and checks scores behind legacy gear",()=>{
  const {pet}=ALL_STAR_ACHIEVEMENT;
  const best=Object.fromEntries(Object.entries(ARENA_RATINGS).map(([map,{scores}])=>[map,scores[2]]));
  const load=raw=>createProgression(memoryStorage([[PROGRESS_KEY,JSON.stringify(raw)]]));
  assert.equal(load({best}).isPetUnlocked(pet),true);
  assert.equal(load({best,equippedPet:pet}).equippedPet,pet);
  const legacy=load({best:{...best,reef:240},equippedPet:pet});
  assert.equal(legacy.isUnlocked("dive-kit"),true);
  assert.equal(legacy.isPetUnlocked(pet),false);
  assert.equal(legacy.equippedPet,null);
  assert.deepEqual(legacy.recordScore("reef",2000),{stars:3,reward:null,pet});
});

test("old habitat unlocks carry forward while new runs earn gear at 2,000",()=>{
  const storage=memoryStorage([[PROGRESS_KEY,JSON.stringify({
    best:{reef:240,crystal:179,ice:220},equipped:"dive-kit",
  })]]);
  const progress=createProgression(storage);
  assert.equal(progress.best("reef"),240);
  assert.equal(progress.equipped,"dive-kit");
  assert.equal(progress.isUnlocked("arctic-hood"),true);
  assert.equal(progress.stars("reef"),0);
  assert.equal(progress.recordScore("crystal",180),null);
  const reloaded=createProgression(storage);
  assert.equal(reloaded.equipped,"dive-kit");
  assert.equal(reloaded.isUnlocked("arctic-hood"),true);
  assert.equal(reloaded.isUnlocked("cave-helmet"),false);
  assert.deepEqual(reloaded.recordScore("crystal",2000),{ stars:3,reward:"cave-helmet" });
  assert.deepEqual(reloaded.recordScore("reef",2000),{ stars:3,reward:null });
});

test("Beam and Bomb defeats persist independently and award a crossed milestone once",()=>{
  const storage=memoryStorage();
  const progress=createProgression(storage);
  assert.deepEqual(progress.recordDefeats("beam").map(item=>item.id),["first-burn"]);
  assert.deepEqual(progress.recordDefeats("bomb",9).map(item=>item.id),["first-blast"]);
  assert.equal(progress.isUnlocked("blast-goggles"),false);
  const reloaded=createProgression(storage);
  assert.deepEqual(reloaded.recordDefeats("bomb",2).map(item=>item.id),["blast-specialist"]);
  assert.equal(reloaded.isUnlocked("blast-goggles"),true);
  assert.equal(reloaded.defeats("beam"),1);
  assert.equal(reloaded.defeats("bomb"),11);
  assert.deepEqual(reloaded.recordDefeats("bomb"),[]);
  assert.deepEqual(reloaded.recordDefeats("beam",9),ACHIEVEMENTS.filter(item=>item.id==="plasma-hunter"));
  assert.equal(reloaded.isUnlocked("plasma-visor"),true);
});

test("older or malformed progress cannot equip locked gear",()=>{
  const storage=memoryStorage([[PROGRESS_KEY,JSON.stringify({
    best:{reef:"500",ice:-100},defeats:{beam:4.7,bomb:2},equipped:"arctic-hood",
  })]]);
  const progress=createProgression(storage);
  assert.equal(progress.defeats("bomb"),2);
  assert.equal(progress.defeats("beam"),0);
  assert.equal(progress.stars("reef"),0);
  assert.equal(progress.equipped,null);
  assert.equal(progress.recordScore("unknown",999),null);
  assert.equal(progress.equip("unknown"),false);
});

test("multiplayer knockouts unlock pirate gear separately and only credit new results",()=>{
  const storage=memoryStorage();
  const progress=createProgression(storage);
  const {reward}=MULTIPLAYER_ACHIEVEMENT;
  const firstRoom="0123456789abcdef", secondRoom="fedcba9876543210";
  assert.equal(progress.equip(reward),false);
  assert.equal(progress.recordKnockouts(firstRoom,9),null);
  assert.equal(progress.recordKnockouts(firstRoom,8),null);
  assert.equal(progress.recordKnockouts("invalid",10),null);
  assert.equal(progress.knockouts,9);
  const reloaded=createProgression(storage);
  assert.equal(reloaded.recordKnockouts(firstRoom,9),null);
  assert.equal(reloaded.isUnlocked(reward),false);
  assert.equal(reloaded.recordKnockouts(secondRoom,1),MULTIPLAYER_ACHIEVEMENT);
  assert.equal(reloaded.recordKnockouts(firstRoom,10),null);
  assert.equal(reloaded.knockouts,11);
  assert.equal(reloaded.equip(reward),true);
  assert.equal(createProgression(storage).equipped,reward);
  assert.equal(reloaded.defeats("beam"),0);
  assert.equal(reloaded.defeats("bomb"),0);
  assert.ok(Object.keys(ARENA_RATINGS).every(map=>reloaded.stars(map)===0));
});

test("timed letter hunts unlock the map's pet and save best times independently of headgear",()=>{
  const storage=memoryStorage([[PROGRESS_KEY,JSON.stringify({
    best:{reef:2000},equipped:"dive-kit",equippedPet:"kitten",
  })]]);
  const progress=createProgression(storage);
  assert.equal(progress.equipped,"dive-kit");
  assert.equal(progress.equippedPet,null);
  assert.equal(progress.equipPet("kitten"),false);
  assert.equal(progress.equipPet("invalid-pet"),false);
  assert.equal(progress.recordLetterHunt("ice",25001),null);
  assert.equal(progress.recordLetterHunt("unknown",38001),null);
  assert.equal(progress.isPetUnlocked("octopus"),false);
  assert.deepEqual(progress.recordLetterHunt("reef",21000),{pet:"octopus"});
  assert.equal(progress.isPetUnlocked("seal-pup"),false);
  assert.deepEqual(progress.recordLetterHunt("crystal",28200),{pet:"bat-pup"});
  assert.equal(progress.isPetUnlocked("kitten"),false);
  assert.equal(progress.letterTime("ice"),0);
  assert.deepEqual(progress.recordLetterHunt("ice",18200),{pet:"seal-pup"});
  assert.equal(progress.equipPet("kitten"),false);
  assert.equal(progress.recordLetterHunt("ice",18300),null);

  const reloaded=createProgression(storage);
  assert.equal(reloaded.letterTime("ice"),18200);
  assert.deepEqual(reloaded.recordLetterHunt("ice",17000),{pet:null});
  assert.equal(reloaded.recordLetterHunt("reef",21000),null);
  assert.deepEqual(reloaded.recordLetterHunt("reef",20000),{pet:null});
  assert.deepEqual(reloaded.recordLetterHunt("garden",24000),{pet:"owl"});
  assert.equal(reloaded.equipPet("owl"),true);
  assert.equal(reloaded.equipPet("kitten"),false);
  assert.equal(reloaded.recordLetterHunt("city",28001),null);
  assert.deepEqual(reloaded.recordLetterHunt("city",24400),{pet:"kitten"});
  assert.equal(reloaded.equipPet("seal-pup"),true);
  assert.equal(reloaded.equip(null),true);
  assert.equal(reloaded.equippedPet,"seal-pup");
  assert.equal(reloaded.equip("dive-kit"),true);
  assert.equal(reloaded.equipPet("kitten"),true);
  const saved=createProgression(storage);
  assert.equal(saved.equipped,"dive-kit");
  assert.equal(saved.equippedPet,"kitten");
  assert.equal(saved.equipPet(null),true);
  assert.equal(saved.equipped,"dive-kit");
});

test("past Cloud Garden completions unlock Hazel without taking Marmalade away",()=>{
  const storage=memoryStorage([[PROGRESS_KEY,JSON.stringify({
    letterTimes:{garden:24000},equippedPet:"kitten",legacyHuntPets:[],
  })]]);
  const progress=createProgression(storage);
  assert.equal(progress.equippedPet,"kitten");
  assert.equal(progress.letterTime("city"),0);
  assert.equal(progress.equipPet("owl"),true);
  const saved=createProgression(storage);
  assert.equal(saved.equippedPet,"owl");
  assert.equal(saved.equipPet("kitten"),true);
});

test("earlier Reef and Cavern completions grant the new pets and keep the original unlocks",()=>{
  for (const [map,time,previous,current] of [
    ["reef",34000,"seal-pup","octopus"], ["crystal",43000,"kitten","bat-pup"],
  ]) {
    const storage=memoryStorage([[PROGRESS_KEY,JSON.stringify({letterTimes:{[map]:time},equippedPet:previous})]]);
    const progress=createProgression(storage);
    assert.equal(progress.equippedPet,previous);
    assert.equal(progress.isPetUnlocked(current),true);
    assert.equal(progress.equipPet(current),true);
    const saved=createProgression(storage);
    assert.equal(saved.equippedPet,current);
    assert.equal(saved.letterTime(map),time);
    assert.equal(saved.isPetUnlocked(previous),true);
  }
});

test("saved hunt completions and equipped pets survive shorter timers",()=>{
  const letterTimes={reef:38000,crystal:48000,garden:42000,ice:40000};
  const storage=memoryStorage([[PROGRESS_KEY,JSON.stringify({letterTimes,equippedPet:"seal-pup"})]]);
  const progress=createProgression(storage);
  for (const [map,time] of Object.entries(letterTimes)) assert.equal(progress.letterTime(map),time);
  assert.equal(progress.equippedPet,"seal-pup");
  assert.equal(progress.equipPet("kitten"),true);
  assert.equal(createProgression(storage).equippedPet,"kitten");
});

test("multiplayer relays gear and pet slots and preserves the round's equipment on reconnect",()=>{
  const messages=[];
  const room=createRace("BEEF42","reef",(_,message)=>messages.push(message));
  room.add(0,undefined,3,undefined,{ cosmetic:"top-hat",pet:"penguin" });
  const playerId="a".repeat(32);
  room.add(1,undefined,3,playerId,{ cosmetic:"unknown",pet:"unknown" });
  const profiles=messages.findLast(message=>message.type==="lobby").profiles;
  assert.deepEqual(profiles.map(player=>player.cosmetic),["top-hat",null]);
  assert.deepEqual(profiles.map(player=>player.pet),["penguin",null]);
  const latestProfile=()=>messages.findLast(message=>message.type==="lobby").profiles[1];
  room.input(1,{ type:"profile",cosmetic:"arctic-hood",pet:"bat-pup" });
  assert.equal(latestProfile().cosmetic,"arctic-hood");
  assert.equal(latestProfile().pet,"bat-pup");
  room.input(0,{ type:"start" });
  room.input(1,{ type:"profile",cosmetic:"pirate-hat",pet:"kitten" });
  assert.equal(latestProfile().cosmetic,"arctic-hood");
  assert.equal(latestProfile().pet,"bat-pup");
  room.add(2,undefined,3,playerId,{ cosmetic:"pirate-hat",pet:"kitten" });
  assert.equal(latestProfile().cosmetic,"arctic-hood");
  assert.equal(latestProfile().pet,"bat-pup");
});
