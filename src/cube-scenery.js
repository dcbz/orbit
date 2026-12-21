import * as THREE from 'three';
import { cubeState } from './cube-rules.js';

export function createCubeScenery(mobile,reducedMotion,plate,openings) {
  const root=new THREE.Group();
  root.name='Iron Reliquary';
  const clock={value:0},alarm={value:0};
  const divisions=mobile ? 16 : 24;
  const shell=new THREE.Mesh(new THREE.BoxGeometry(2,2,2,divisions,divisions,divisions),new THREE.ShaderMaterial({
    side:THREE.BackSide,
    uniforms:{clock,alarm,plate:{value:plate}},
    vertexShader:/* glsl */`
      varying vec2 tile;
      varying vec3 world;
      varying float lighting;
      void main(){
        tile=uv;
        vec2 cell=abs(fract(uv*4.0)-.5);
        float recess=smoothstep(.37,.50,max(cell.x,cell.y));
        vec3 surface=position+normal*.011*recess;
        world=(modelMatrix*vec4(surface,1.0)).xyz;
        lighting=.75+.23*max(0.0,normal.y)+.23*max(0.0,normal.z);
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.0);
      }
    `,
    fragmentShader:/* glsl */`
      uniform sampler2D plate;
      uniform float clock,alarm;
      varying vec2 tile;
      varying vec3 world;
      varying float lighting;
      void main(){
        vec2 uv=tile*4.0;
        vec2 cell=abs(fract(uv)-.5);
        float border=.5-max(cell.x,cell.y);
        float edge=.5-max(abs(tile.x-.5),abs(tile.y-.5));
        float bevel=smoothstep(0.0,.023,border);
        float vent=1.0-smoothstep(.009,.024+fwidth(border),border);
        float channel=exp(-edge*49.0)*(.82+.18*cos(tile.x*42.0+tile.y*51.0));
        vec2 p=tile-.5;
        float dial=1.0-smoothstep(.001,.006+fwidth(length(p)),abs(length(p)-.303));
        float studs=1.0-smoothstep(.027,.052,length(cell-.458));
        float sweep=.76+.24*sin(clock*2.1-edge*19.0);
        float warning=alarm*(.72+.28*sin(clock*4.0));
        float nearby=exp(-distance(cameraPosition,world)*.075);
        vec3 base=texture2D(plate,uv).rgb*(lighting+.63*nearby)*(mix(.39,1.25,bevel));
        base+=vec3(.22,.083,.027)*(.24*studs+.46*channel);
        vec3 heat=vec3(1.0,.109,.026)*(vent*(.12+.53*warning)+channel*(.43+.55*warning)*sweep);
        heat+=vec3(.84,.23,.047)*dial*(.11+.32*warning);
        vec3 metal=mix(base,vec3(.045,.022,.025),.40*(1.0-nearby));
        gl_FragColor=vec4(metal+heat,1.0);
        #include <colorspace_fragment>
      }
    `,
  }));
  shell.name='Six moving pressure walls';
  openings.attach(shell.material);
  root.add(shell);

  const positions=[],seeds=[];
  for (let i=0;i<(mobile ? 36 : 64);i++) {
    positions.push(.95*Math.sin(i*31.47),.91*Math.sin(i*7.32),.95*Math.cos(i*18.16));
    seeds.push((i*.61803399)%1);
  }
  const emberGeometry=new THREE.BufferGeometry();
  emberGeometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  emberGeometry.setAttribute('seed',new THREE.Float32BufferAttribute(seeds,1));
  const embers=new THREE.Points(emberGeometry,new THREE.ShaderMaterial({
    uniforms:{clock,alarm},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:/* glsl */`
      uniform float clock,alarm;
      attribute float seed;
      varying float glow;
      void main(){
        float rise=fract(seed+clock*.16);
        vec3 drift=vec3(.031*sin(seed*39.0+clock),rise*.22-.11,.024*cos(seed*22.0+clock));
        vec4 eye=modelViewMatrix*vec4(position+drift,1.0);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(57.0/max(1.0,-eye.z),1.0,5.0);
        glow=sin(rise*3.14159265)*(.44+.42*alarm);
      }
    `,
    fragmentShader:/* glsl */`
      varying float glow;
      void main(){
        float alpha=(1.0-smoothstep(.08,.49,length(gl_PointCoord-.5)))*glow;
        gl_FragColor=vec4(1.0,.41,.098,alpha);
        #include <colorspace_fragment>
      }
    `,
  }));
  embers.name='Reliquary embers';
  embers.frustumCulled=false;
  root.add(embers);

  function update(time) {
    const squeeze=cubeState(time);
    root.scale.setScalar(squeeze.half);
    clock.value=reducedMotion.matches ? 0 : time;
    alarm.value=squeeze.phase==='closing' ? 1 : squeeze.phase==='warning' ? 1-squeeze.left*.18 : squeeze.phase==='final' ? .46 : 0;
    embers.visible=!reducedMotion.matches;
    return squeeze;
  }
  update(0);
  return {root,update};
}
