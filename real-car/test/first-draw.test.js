/* node --test real-car/test/*.test.js — the town's first drawing is spread
 * over many calls, each thing drawn once, and the scene left as it was. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('each thing is drawn once, a few at a time, and then left as it was', () => {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/first-draw.js', 'utf8'),
    { window, RC: window.RC, performance });
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  const sun = new THREE.DirectionalLight();
  scene.add(sun);
  const add = () => { const m = new THREE.Mesh(); scene.add(m); return m; };
  const things = Array.from({ length: 100 }, add);
  const hidden = add();
  hidden.visible = false;
  const drawn = [];
  const renderer = { render() {
    const now = scene.children.filter(o => o.isMesh && o.layers.test(cam.layers));
    assert.ok(sun.layers.test(cam.layers), 'lit as the town is');
    assert.ok(now.length <= 32);
    drawn.push(...now);
  } };
  const step = window.RC.firstDraw.create();
  let calls = 0;
  while (!step(renderer, scene, sun, cam)) calls++;
  assert.ok(calls > 1);
  assert.strictEqual(new Set(drawn).size, 100);
  assert.strictEqual(drawn.length, 100);
  assert.ok(things.every(m => m.frustumCulled && m.layers.mask === 1));
  assert.strictEqual(cam.layers.mask, 1);
  /* what shows later is drawn then, and only that */
  hidden.visible = true;
  while (!step(renderer, scene, sun, cam)) calls++;
  assert.strictEqual(drawn.length, 101);
});

test('a scene that keeps gaining things does not keep the caller waiting', () => {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/first-draw.js', 'utf8'),
    { window, RC: window.RC, performance });
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  const sun = new THREE.DirectionalLight();
  scene.add(new THREE.Mesh());
  const step = window.RC.firstDraw.create();
  const renderer = { render() { scene.add(new THREE.Mesh()); } };
  let calls = 0;
  while (!step(renderer, scene, sun, cam)) assert.ok(++calls < 100, 'still not done');
});
