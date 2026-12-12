import assert from 'node:assert/strict';
import test from 'node:test';
import { createRenderQuality } from '../src/render-quality.js';

test('render quality drops under load and recovers only after sustained improvement',()=>{
  const quality=createRenderQuality(3);
  const sample=(delta,count,playing=true)=>Array.from({length:count},()=>quality(delta,playing)).at(-1);
  assert.equal(sample(.06,15),1);
  assert.equal(sample(.06,15),2);
  assert.equal(sample(.06,15),2);
  assert.equal(sample(.016,130),2);
  assert.equal(sample(.016,130,false),2);
  assert.equal(sample(.016,260),1);
  assert.equal(sample(.016,260),0);
  assert.equal(quality(2,true),0);
});
