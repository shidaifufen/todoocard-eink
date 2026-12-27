import test from 'node:test';
import assert from 'node:assert/strict';
import {load,minimumCardScale,withoutGeneration} from '../lib/store.js';

test('new cards use a 140 percent minimum size and older saved layouts are raised to it',()=>{
  assert.equal(minimumCardScale,140);
  assert.equal(withoutGeneration({}).scale,140);
  assert.equal(withoutGeneration({scale:80}).scale,140);
  assert.equal(withoutGeneration({scale:100}).scale,140);
  assert.equal(withoutGeneration({scale:141}).scale,141);
  assert.equal(withoutGeneration({scale:190}).scale,150);
  assert.equal(withoutGeneration({scale:'invalid'}).scale,140);
});

test('loading an older saved scale persists the new readable minimum',()=>{
  let saved;
  globalThis.wx={
    getStorageSync:()=>({scale:100,quote:'keep this card',history:[{id:'history-1'}]}),
    setStorageSync:(key,state)=>saved={key,state},
  };
  const state=load();
  assert.equal(state.scale,140);
  assert.equal(state.quote,'keep this card');
  assert.deepEqual(state.history,[{id:'history-1'}]);
  assert.equal(saved.state.scale,140);
});
