import * as THREE from 'three';

const mouthWaves = [[.085, 5, .7], [.052, 9, 1.8]];
export const mouthWidth = 2.98;
export const mouthHeight = 2.83;
export function mouthRadius(angle) {
  return mouthWaves.reduce((radius, [size, frequency, phase]) =>
    radius + size * Math.sin(frequency * angle + phase), 1);
}

let fracture, glow;
function paintFracture(luminous) {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.lineJoin = ctx.lineCap = 'round';

  // One uneven break through the rock with fine fractures at its elbows.
  const cracks = [
    [[127,20,0],[137,37,2.2],[137,58,5],[156,79,8],[146,104,10],
      [173,127,11],[162,152,9],[180,167,7],[166,186,6],[183,210,3],[187,239,0]],
    [[156,79,4],[183,67,4.5],[204,69,4],[224,48,2.5],[246,43,0]],
    [[146,104,5],[123,113,5],[112,132,4],[87,128,3],[63,144,0]],
    [[173,127,5],[199,123,4.6],[217,139,3.4],[244,146,2],[269,143,0]],
    [[180,167,4],[211,178,4],[221,199,2.4],[239,204,0]],
    [[166,186,3],[143,193,3],[136,212,2],[115,226,0]],
    [[112,132,2.4],[105,151,2],[84,159,0]],
    [[217,139,2.3],[233,128,2],[252,127,0]],
    [[137,58,2.8],[116,52,2],[105,39,0]],
  ];
  function draw(path, color, scale, shiftX=0, shiftY=0) {
    ctx.fillStyle = color;
    const edge = (i, side) => {
      const [x,y,width] = path[i];
      const first = path[Math.max(0,i-1)], last = path[Math.min(path.length-1,i+1)];
      const dx = last[0]-first[0], dy = last[1]-first[1], length = Math.hypot(dx,dy);
      return [x + shiftX - side*dy/length*width*scale*.5,
        y + shiftY + side*dx/length*width*scale*.5];
    };
    ctx.beginPath();
    ctx.moveTo(...edge(0,1));
    for (let i=1;i<path.length;i++) ctx.lineTo(...edge(i,1));
    for (let i=path.length-1;i>=0;i--) ctx.lineTo(...edge(i,-1));
    ctx.closePath();
    ctx.fill();
  }
  if (luminous) {
    ctx.shadowBlur=8;
    ctx.shadowColor='rgba(255,255,255,.55)';
    for (const path of cracks) draw(path,'rgba(255,255,255,.52)',.55);
    ctx.shadowBlur=0;
    for (const path of cracks) draw(path,'rgba(255,255,255,.63)',.26);
  } else {
    for (const path of cracks) draw(path,'rgba(172,174,176,.44)',1.46,-1.6,-1.9);
    for (const path of cracks) draw(path,'rgba(54,51,54,.72)',1.24,1.2,1.3);
    for (const path of cracks) draw(path,'#131116',.81);
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.anisotropy=4;
  return texture;
}
export const wallFractureTexture=()=>fracture ??=paintFracture(false);
export const wallFractureGlow=()=>glow ??=paintFracture(true);

export function createTunnelApertures() {
  const entrance={value:new THREE.Vector4()};
  const exit={value:new THREE.Vector4()};
  const entranceAxis={value:new THREE.Vector3()};
  const exitAxis={value:new THREE.Vector3()};
  const size={value:new THREE.Vector2(1,1)};
  const open={value:0}, enabled={value:0};
  const waves=mouthWaves.map(([amplitude,frequency,phase]) =>
    `${amplitude} * sin(${frequency.toFixed(1)} * a + ${phase})`).join(' + ');
  const projection=/* glsl */`
    varying vec3 faultPosition;
    uniform vec4 faultEntrance, faultExit;
    uniform vec3 faultEntranceAxis, faultExitAxis;
    uniform float faultOpen;
    vec3 faultCoordinates(vec4 seat, vec3 axis) {
      vec2 offset=faultPosition.xz-seat.xz;
      if (axis.z>.5) {
        return vec3(dot(offset,vec2(axis.y,-axis.x)),faultPosition.y-seat.y,dot(offset,axis.xy));
      }
      vec2 radial=normalize(seat.xz), xz=faultPosition.xz;
      float angle=atan(dot(xz,vec2(-radial.y,radial.x)),dot(xz,radial));
      return vec3(angle*seat.w,faultPosition.y-seat.y,seat.w-length(xz));
    }
    bool faultMouth(vec3 offset) {
      if (offset.z<-3.5 || offset.z>3.2) return false;
      vec2 point=offset.xy/vec2(${mouthWidth},${mouthHeight});
      if (any(greaterThan(abs(point),vec2(1.16)))) return false;
      float a=atan(point.y,point.x);
      return length(point)<1.0+${waves};
    }
  `;
  const cut=/* glsl */`
    if (faultOpen>.5 && (faultMouth(faultCoordinates(faultEntrance,faultEntranceAxis))
      || faultMouth(faultCoordinates(faultExit,faultExitAxis)))) discard;
  `;
  function attach(material,{cave=false}={}) {
    const compile=material.onBeforeCompile;
    const key=material.customProgramCacheKey();
    const custom=material.isShaderMaterial;
    material.customProgramCacheKey=()=>key+(cave ? '-glowing-wall-fault' : '-tunnel-opening');
    material.onBeforeCompile=function(shader,renderer) {
      compile.call(this,shader,renderer);
      Object.assign(shader.uniforms,{
        faultEntrance:entrance, faultExit:exit, faultEntranceAxis:entranceAxis, faultExitAxis:exitAxis, faultOpen:open,
      });
      const position=/* glsl */`
        vec4 faultVertex=vec4(position,1.0);
        #ifdef USE_INSTANCING
          faultVertex=instanceMatrix*faultVertex;
        #endif
        faultPosition=(modelMatrix*faultVertex).xyz;
      `;
      shader.vertexShader='varying vec3 faultPosition;\n'+(custom
        ? shader.vertexShader.replace(/void\s+main\s*\(\s*\)\s*\{/,main=>main+position)
        : shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>'+position));
      const stage=custom ? '#include <colorspace_fragment>' : '#include <alphatest_fragment>';
      shader.fragmentShader=projection+shader.fragmentShader.replace(stage,cut+stage);
      if (!cave) return;
      Object.assign(shader.uniforms,{faultSize:size,faultEnabled:enabled,
        faultCrack:{value:wallFractureTexture()},faultGlow:{value:wallFractureGlow()}});
      shader.fragmentShader=/* glsl */`
        uniform sampler2D faultCrack,faultGlow;
        uniform vec2 faultSize;
        uniform float faultEnabled;
      `+shader.fragmentShader.replace('#include <opaque_fragment>',`
        vec2 faultUV=faultCoordinates(faultEntrance,faultEntranceAxis).xy/faultSize+.5;
        if (faultEnabled>.5 && faultOpen<.5 && all(greaterThan(faultUV,vec2(0.0)))
          && all(lessThan(faultUV,vec2(1.0)))) {
          vec4 crack=texture2D(faultCrack,faultUV);
          float seep=texture2D(faultGlow,faultUV).a;
          outgoingLight*=mix(1.0,.125+3.9*crack.r,crack.a);
          outgoingLight+=vec3(.067,.188,.255)*seep;
        }
        #include <opaque_fragment>
      `);
    };
  }
  function set(plan) {
    enabled.value=Number(Boolean(plan));
    open.value=Number(Boolean(plan?.open));
    if (!plan) return;
    for (const [center,axis,place] of [[entrance,entranceAxis,plan.entry],[exit,exitAxis,plan.exit]]) {
      const {x,y,z}=place.position;
      center.value.set(x,y,z,Math.hypot(x,z));
      axis.value.set(place.normal.x,place.normal.z,Number(place.flat));
    }
    size.value.set(plan.entry.wide,plan.entry.tall);
  }
  return {attach,set};
}
