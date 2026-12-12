import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { createArenaLayout } from "../src/arena-layout.js";
import { outsideArena } from "../src/arena-shape.js";
import { createPortalCamera, PORTAL_DETAIL_LAYER, PORTAL_PREVIEW_LAYER, PORTAL_VIEW_EXTENT } from "../src/portal-camera.js";
import { createPortalEffects } from "../src/portal-effects.js";
import { CLASSES, SKINS, skinHex } from "../src/race-rules.js";
import { createRace } from "../src/race-engine.js";
import { addPortalSeam, advancePortalShot, createPortalPair, firePortal, portalCrossing, portalView, tracePortalShot,
  PORTAL, PORTAL_ROOM_PROTOCOL, portalColor } from "../src/portal-rules.js";
import { blastHitsSnake, portalTrailForReconnect, seedTrail, snakeContacts, tailHasPassed } from "../src/snake-contact.js";

const point=(x,y,z)=>({x,y,z});
const north=point(0,0,-1), east=point(1,0,0);
const riftwalker=CLASSES.findIndex(({ability})=>ability.id==="portal");

test("each skin gets its own color and a hue opposite",()=>{
  for (const [i] of SKINS.entries()) {
    const hex=skinHex(i);
    assert.equal(portalColor(hex,0),hex);
    const a=new THREE.Color(hex).getHSL({},THREE.SRGBColorSpace);
    const b=new THREE.Color(portalColor(hex,1)).getHSL({},THREE.SRGBColorSpace);
    assert.ok(Math.abs(Math.abs(a.h-b.h)-.5)<.006);
    assert.ok(Math.abs(a.s-b.s)<.012 && Math.abs(a.l-b.l)<.006);
  }
});

test("portal shots travel beyond the old cap and attach to their first surface on impact",()=>{
  const pair=createPortalPair(2);
  const wall={center:point(0,-5,-23),halfX:6,halfZ:.5,verticalRadius:5};
  const farWall={center:point(25,-5,3),halfX:.5,halfZ:6,verticalRadius:5};
  const blockers=[wall,farWall], start=point(0,-5,0);
  assert.equal(firePortal(pair,"city",blockers,start,north,0),true);
  assert.ok(portalView(pair,.15).shot.progress>0);
  assert.equal(advancePortalShot(pair,.30),null);
  assert.deepEqual(pair.gates,[null,null]);
  assert.equal(firePortal(pair,"city",blockers,start,north,.31),false);
  assert.equal(advancePortalShot(pair,.42).placed,true);
  const first=pair.gates[0];
  assert.equal(first.owner,2);
  assert.ok(Math.abs(first.z-(-22.5+.66))<.007);
  assert.deepEqual(first.normal,point(0,0,1));
  assert.equal(firePortal(pair,"city",blockers,start,north,1),true);
  assert.equal(advancePortalShot(pair,1.42).placed,false);
  assert.equal(pair.gates[1],null);
  assert.equal(firePortal(pair,"city",blockers,point(3,-5,3),east,2),true);
  assert.equal(advancePortalShot(pair,2.42).linked,true);
  assert.deepEqual(pair.gates.map(p=>p.side),[0,1]);
  assert.equal(pair.next,0);
  const old=pair.gates[1];
  assert.equal(firePortal(pair,"city",[],point(-10,0,0),point(0,-1,0),3),true);
  assert.equal(advancePortalShot(pair,3.3).placed,true);
  assert.equal(pair.gates[1],old);
  assert.equal(portalView(pair,PORTAL.lifetime+3.3),null);
  assert.equal(firePortal(pair,"city",[],point(0,0,0),north,PORTAL.lifetime+3.3),true);
  assert.equal(advancePortalShot(pair,PORTAL.lifetime+4.1).placed,false);
  assert.deepEqual(pair.gates,[null,null]); // an open street end is not a wall
});

test("a shot stops at small or moving scenery without opening a floating gate",()=>{
  const pair=createPortalPair();
  const bin={center:point(0,-11.9,-8),radius:.55,verticalRadius:1.1};
  const start=point(0,-11.9,0);
  assert.ok(Math.abs(tracePortalShot("city",[bin],start,north).hit.z+7.45)<.006);
  assert.equal(firePortal(pair,"city",[bin],start,north,0),true);
  const hit=advancePortalShot(pair,.2);
  assert.equal(hit.placed,false);
  assert.ok(Math.abs(hit.point.z+7.45)<.006);
  const wall={center:point(0,-6,-28),halfX:6,halfZ:.5,verticalRadius:6};
  firePortal(pair,"city",[wall],start,north,1);
  const traffic=advancePortalShot(pair,1.3,p=>p.z < -7 && p.z > -9);
  assert.ok(traffic.point.z < -7 && traffic.point.z > -7.25);
  assert.equal(traffic.placed,false);
  assert.equal(pair.shot,null);
});

test("portals fit the uneven Neon Reef wall and can shift clear of the waterline",()=>{
  const map="reef", {blockers}=createArenaLayout(map,123);
  const pair=createPortalPair();
  const start=point(4,0,0), high=point(-4,11,0), west=point(-1,0,0);
  const hit=tracePortalShot(map,blockers,start,east);
  assert.ok(hit.hit.x>40);
  assert.ok(firePortal(pair,map,blockers,start,east,0));
  assert.equal(advancePortalShot(pair,1).placed,true);
  assert.ok(firePortal(pair,map,blockers,high,west,1));
  assert.equal(advancePortalShot(pair,2).linked,true);
  const [entrance,exit]=pair.gates;
  assert.ok(entrance.x>38 && entrance.normal.x<-.75);
  assert.ok(exit.x < -38 && exit.normal.x>.75);
  assert.ok(exit.y < high.y-.25);

  const approach=point(-entrance.normal.x,-entrance.normal.y,-entrance.normal.z);
  const from=point(entrance.x-approach.x*.2,entrance.y-approach.y*.2,entrance.z-approach.z*.2);
  const to=point(entrance.x+approach.x*.2,entrance.y+approach.y*.2,entrance.z+approach.z*.2);
  const transit=portalCrossing([pair],from,to,approach,2,map,blockers);
  assert.ok(transit);
  assert.ok(!outsideArena(map,transit.destination,.53));
  assert.ok(transit.destination.x>exit.x && transit.direction.x>.75);
});

test("the view projects real exit geometry in parallax and clips the wall behind it",()=>{
  const {camera,frame}=createPortalCamera();
  const entry={...point(0,0,-4),normal:point(0,0,1)};
  const exit={...point(14,0,3),normal:point(-1,0,0)};
  assert.equal(frame(new THREE.Vector3(1,2,4),entry,exit),true);
  const sample=new THREE.Vector3(exit.x,exit.y+PORTAL_VIEW_EXTENT,exit.z-PORTAL_VIEW_EXTENT).project(camera);
  // This world-space corner is the same corner of the entrance after turning through the pair.
  assert.ok(Math.abs(sample.x-1)<1e-8);
  assert.ok(Math.abs(sample.y-1)<1e-8);
  assert.ok(sample.z < -1); // the near plane lies just beyond the exit
  const behind=new THREE.Vector3(exit.x+.25,0,3).project(camera);
  const ahead=new THREE.Vector3(exit.x-1,0,3).project(camera);
  assert.ok(behind.z < -1 && ahead.z > -1);
  const close=ahead.x;
  assert.equal(frame(new THREE.Vector3(-2,2,4),entry,exit),true);
  assert.notEqual(new THREE.Vector3(exit.x-1,0,3).project(camera).x,close);
  assert.equal(frame(new THREE.Vector3(1,0,-5),entry,exit),false);
});

test("mobile portal renders use smaller views and leave the main scene settings intact",()=>{
  for (const mobile of [true,false]) {
    const scene=new THREE.Scene(), main=new THREE.PerspectiveCamera(60,1,.1,120);
    scene.fog=new THREE.FogExp2(0x839aa9,.018);
    scene.background=new THREE.Color(0x334052);
    const originalBackground=scene.background;
    const world=new THREE.Group();
    scene.add(world);
    const effects=createPortalEffects(world,{matches:false},mobile);
    const a={...point(0,0,-4),normal:point(0,0,1),side:0,id:1,owner:0};
    const b={...point(14,0,3),normal:point(-1,0,0),side:1,id:2,owner:0};
    effects.sync([{owner:0,gates:[a,b]}],0);
    effects.draw(0,[]);
    const renders=[];
    const screen={id:"main"};
    const renderer={
      current:screen,
      shadowMap:{autoUpdate:true,needsUpdate:true},
      getRenderTarget(){return this.current;},
      setRenderTarget(target){this.current=target;},
      render(scene,camera){
        assert.equal(world.getObjectByName("Linked portals").visible,false);
        assert.deepEqual(this.shadowMap,{autoUpdate:!mobile,needsUpdate:!mobile});
        renders.push({size:this.current.width,distance:Math.round(camera.far-camera.near),
          detail:camera.layers.isEnabled(PORTAL_DETAIL_LAYER),preview:camera.layers.isEnabled(PORTAL_PREVIEW_LAYER),
          depth:!!this.current.depthTexture,density:scene.fog.density});
      }
    };
    effects.updateViews(renderer,scene,main,1);
    effects.updateViews(renderer,scene,main,1.1,0);
    effects.updateViews(renderer,scene,main,1.4,2);
    main.position.z=30;
    effects.updateViews(renderer,scene,main,2,0);
    assert.equal(renders.length,mobile?2:4);
    assert.deepEqual(renders.map(({size,distance,detail,preview})=>[size,distance,detail,preview]),
      mobile ? [[96,32,false,true],[72,22,false,true]] : Array(4).fill([320,150,true,false]));
    assert.ok(renders.every(({density,depth})=>density===.018 && depth===mobile));
    assert.equal(scene.fog.density,.018);
    assert.equal(scene.background,originalBackground);
    assert.equal(renderer.getRenderTarget(),screen);
    assert.deepEqual(renderer.shadowMap,{autoUpdate:true,needsUpdate:true});
    assert.equal(world.getObjectByName("Linked portals").visible,true);

    if (mobile) {
      effects.clear();
      const closer={...a,z:-2,owner:1};
      effects.sync([{owner:0,gates:[a,b]},{owner:1,gates:[closer,{...b,owner:1}]}],0);
      effects.draw(0,[]);
      main.position.z=0;
      effects.updateViews(renderer,scene,main,3);
      const gates=world.getObjectByName("Linked portals").children.slice(0,4);
      assert.deepEqual(gates.map(gate=>gate.material.uniforms.showView.value),[0,0,1,0]);
    }
  }
});

test("closed portals and trail seams cannot show a view from an earlier link or arena",()=>{
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(60,1,.1,120);
  const effects=createPortalEffects(scene,{matches:false},true);
  const a={...point(0,0,-4),normal:point(0,0,1),side:0,id:1,owner:0};
  const b={...point(14,0,3),normal:point(-1,0,0),side:1,id:2,owner:0};
  const [gate]=scene.getObjectByName("Linked portals").children;
  const uniforms=gate.material.uniforms;
  const renderer={
    current:null,
    renders:[],
    shadowMap:{autoUpdate:true,needsUpdate:false},
    getRenderTarget(){return this.current;},
    setRenderTarget(target){this.current=target;},
    render(){this.renders.push(this.current);}
  };
  function draw(gates,seams=[]) {
    effects.sync([{owner:0,gates}],0);
    effects.draw(0,seams);
  }

  draw([a,b]);
  effects.updateViews(renderer,scene,camera,1);
  const [oldTarget]=renderer.renders;
  assert.equal(uniforms.viewMap.value,oldTarget.texture);
  assert.equal(uniforms.showView.value,1);

  draw([a,null]);
  effects.updateViews(renderer,scene,camera,2);
  assert.equal(renderer.renders.length,1);
  assert.equal(uniforms.linked.value,0);
  assert.equal(uniforms.showView.value,0);
  assert.equal(uniforms.viewMap.value,null);
  assert.equal(uniforms.viewDepth.value,null);

  draw([null,null],[a,b]);
  assert.equal(uniforms.linked.value,-1);
  assert.equal(uniforms.showView.value,0);

  let disposed=false;
  oldTarget.addEventListener("dispose",()=>{disposed=true;});
  effects.clear();
  assert.ok(disposed);
  assert.equal(gate.visible,false);
  draw([a,b]);
  assert.equal(uniforms.showView.value,0);
  effects.updateViews(renderer,scene,camera,1.01);
  assert.equal(renderer.renders.length,2);
  assert.notEqual(renderer.renders[1],oldTarget);
  assert.equal(uniforms.viewMap.value,renderer.renders[1].texture);
});

test("a front crossing preserves momentum, skips the gap, and checks the whole exit",()=>{
  const pair=createPortalPair();
  pair.gates=[{...point(0,0,-5),normal:point(0,0,1)},{...point(16,0,-4),normal:point(-1,0,0)}];
  pair.endAt=PORTAL.lifetime;
  const [a,b]=pair.gates;
  const from=point(a.x+.27,a.y+.23,a.z+.27);
  const to=point(a.x+.27,a.y+.23,a.z-.44);
  const warp=portalCrossing([pair],from,to,north,2,"city",[]);
  assert.ok(warp);
  assert.ok(Math.abs(warp.destination.x-(b.x-.44-PORTAL.exitOffset))<1e-10);
  assert.ok(Math.abs(warp.destination.y-(b.y+.23))<1e-10);
  assert.ok(Math.abs(warp.destination.z-(b.z-.27))<1e-10);
  assert.deepEqual(warp.direction,point(-1,0,0));
  const edge=portalCrossing([pair],point(a.x+1.42,a.y,a.z+.4),point(a.x+1.42,a.y,a.z-.4),north,2,"city",[]);
  assert.ok(edge);
  assert.ok(Math.abs(edge.destination.z-(b.z-1.42))<1e-10);
  assert.equal(portalCrossing([pair],from,to,north,2,"city",[],()=>true),null);
  assert.equal(portalCrossing([pair],to,from,point(0,0,1),2,"city",[]),null);
  assert.equal(portalCrossing([pair],point(a.x+2,a.y,a.z+.4),point(a.x+2,a.y,a.z-.4),north,2,"city",[]),null);
  const back=portalCrossing([pair],point(b.x-.5,b.y,b.z),point(b.x+.4,b.y,b.z),east,2,"city",[]);
  assert.ok(back);
  assert.deepEqual(back.direction,point(0,0,1));
  pair.gates[1]=null;
  assert.equal(portalCrossing([pair],from,to,north,2,"city",[]),null);
});

test("a split trail keeps its real length and can be hit on both sides but not between portals",()=>{
  const anchor=point(-.6,0,0);
  const trail=[anchor,point(-1,0,0),point(-2,0,0),point(-3,0,0),point(-4,0,0)];
  const entry=point(0,0,0), exit=point(0,0,18), head=point(0,0,19);
  addPortalSeam(trail,{entry,exit,entryGate:{},exitGate:{}});
  assert.equal(tailHasPassed(head,trail,5,anchor),false);
  assert.equal(blastHitsSnake(point(-1,0,0),.3,head,trail,5),true);
  assert.equal(blastHitsSnake(point(0,0,18.75),.3,head,trail,5),true);
  assert.equal(blastHitsSnake(point(0,0,9),1,head,trail,5),false);
  const snake={...head,trail,previous:point(0,0,18.8),length:5,slot:0};
  const rival={x:0,y:0,z:9,yaw:0,pitch:0,length:5,slot:1};
  seedTrail(rival);
  snake.portalApproach={from:point(0,0,-.4),to:entry,fraction:.3};
  assert.equal(snakeContacts([snake,rival],true).size,0);
  Object.assign(rival,point(0,0,-.5));
  seedTrail(rival);
  assert.deepEqual([...snakeContacts([snake,rival],true)],[[0,"head-on"],[1,"head-on"]]);
  assert.ok(portalTrailForReconnect(snake).some(sample=>sample[3]));
});

test("multiplayer sends linked portals, lets another class traverse, and restores split trails on reconnect",t=>{
  let now=1000;
  t.mock.method(performance,"now",()=>now);
  const messages=[[],[],[]];
  const room=createRace("RIFT42","city",(slot,msg)=>messages[slot].push(msg),"harvest",42);
  const guestId="a".repeat(32);
  room.add(0,undefined,PORTAL_ROOM_PROTOCOL,undefined,{cls:riftwalker,skin:4});
  room.add(1,undefined,PORTAL_ROOM_PROTOCOL,guestId,{cls:0});
  room.input(0,{type:"start"});
  const [host,guest]=room.state.players.values();
  for (const item of room.state.items) item.z=999;
  const pose=(p,x,y,z,yaw)=>{
    Object.assign(p,{x,y,z,yaw,pitch:0,sx:0,sy:0});
    seedTrail(p);
  };
  const latest=(slot,type)=>messages[slot].findLast(message=>message.type===type);
  pose(host,0,-4,0,-Math.PI/2);
  pose(guest,-23,14,18,0);
  room.input(1,{type:"act"});
  assert.equal(guest.portals,null);
  room.input(0,{type:"act"});
  assert.ok(latest(0,"frame").portals[0].shot);
  assert.equal(latest(1,"frame").portals[0].shot.color,skinHex(4));
  assert.deepEqual(latest(0,"frame").portals[0].gates,[null,null]);
  while (room.state.elapsed<25) {
    now+=1000/30;
    room.tick();
  }
  assert.equal(latest(1,"portal-impact").placed,true);
  pose(host,0,-4,0,Math.PI/2);
  room.input(0,{type:"act"});
  while (room.state.elapsed<37) {
    now+=1000/30;
    room.tick();
  }
  const [pair]=latest(1,"frame").portals;
  assert.ok(pair.gates.every(Boolean));
  assert.deepEqual(pair.gates.map(gate=>gate.color),[skinHex(4),portalColor(skinHex(4),1)]);
  assert.deepEqual(pair,latest(0,"frame").portals[0]);
  const [entrance,exit]=pair.gates;
  pose(guest,entrance.x+.1,entrance.y,entrance.z+1.42,-Math.PI/2);
  now+=1000/30;room.tick();
  const transit=latest(1,"portal-transit");
  assert.equal(transit.slot,1);
  assert.deepEqual(transit,latest(0,"portal-transit"));
  assert.ok(guest.x<exit.x && guest.x>exit.x-1 && Math.abs(guest.yaw+Math.PI/2)<1e-8);
  assert.ok(Math.abs(guest.z-(exit.z+1.42))<1e-8);
  assert.equal(guest.life,transit.life);
  assert.ok(guest.trail.some(sample=>sample.portalBreak));
  assert.ok(room.add(2,undefined,PORTAL_ROOM_PROTOCOL,guestId,{cls:0}));
  const restored=latest(2,"frame").players.find(player=>player.slot===1);
  assert.ok(restored.portalTrail.some(sample=>sample[3]));
  assert.ok(latest(2,"frame").portals[0].gates.every(Boolean));
});
