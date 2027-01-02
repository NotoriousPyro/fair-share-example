/* node --test real-car/test/ — detail comes near the camera, goes when it is
 * left, and what is kept stays bounded. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function load() {
  const RC = {};
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/world/streaming.js', 'utf8'),
    { window: { RC }, RC, performance: { now: () => 0 } });
  return RC.streaming;
}

test('detail follows the camera, never with a gap or twice, and stays bounded', () => {
  const streaming = load();
  streaming.reach(100, 140, 3);
  const live = new Set(), things = [];
  for (let x = 0; x <= 2000; x += 50) {
    const thing = { x, z: 0, on: false, shown: false,
      build: () => { const d = {}; live.add(d); return d; },
      attach() {}, detach() {}, dispose: d => { assert.ok(live.delete(d)); },
      far(shown) { this.shown = shown; } };
    things.push(thing);
    streaming.add(thing);
  }
  let ms = 0;
  const go = (x, y) => streaming.update({ position: { x, y: y || 0, z: 0 } }, ms += 100);
  const check = x => {
    things.forEach(t => assert.strictEqual(t.on, !t.shown, 'drawn once: ' + t.x));
    things.filter(t => Math.abs(t.x - x) <= 100).forEach(t => assert.ok(t.on, 'near and whole: ' + t.x));
    assert.ok(live.size <= streaming.stats().resident + 3, 'kept: ' + live.size);
  };
  let most = 0;
  for (let round = 0; round < 3; round++) {
    for (let x = 0; x <= 2000; x += 5) { go(x); check(x); most = Math.max(most, live.size); }
    for (let x = 2000; x >= 0; x -= 5) { go(x); check(x); assert.ok(live.size <= most); }
  }
  assert.ok(streaming.stats().freed > 100, 'what was left behind is freed');
  /* from high up the stand-ins do */
  go(0, 500);
  assert.strictEqual(streaming.stats().resident, 0);
});

test('a tree keeps its place and what stops a shot, with or without its detail', () => {
  const RC = { models: {} };
  const ctx = new Proxy({}, { get: () => () => {} });
  const document = { createElement: () => ({ getContext: () => ctx }) };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/trees.js', 'utf8'),
    { window: { RC }, RC, THREE, document });
  const node = RC.models.trees.node(1, 20, 30);
  assert.strictEqual(node.name, 'tree_conifer');
  assert.ok(node.userData.size.height > 7);
  const shot = () => {
    node.updateMatrixWorld(true);
    return new THREE.Raycaster(new THREE.Vector3(-10, 1, 0), new THREE.Vector3(1, 0, 0))
      .intersectObject(node, true).map(h => h.distance.toFixed(3));
  };
  const bare = shot();
  assert.ok(bare.length, 'the trunk is there');
  RC.models.trees.detail(node).forEach(l => node.addLevel(l.object, l.distance));
  assert.deepStrictEqual(shot(), bare);
});
