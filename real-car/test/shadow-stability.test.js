/* node --test real-car/test/ — stable light-space placement for the sun's
   shadow map (js/shadow-stability.js): the snap holds sun and target on the
   shadow texel grid in the light's own plane without changing the light's
   direction, so a low-settings map redrawn every third draw sees the same
   grid cell and the shadow edges stop swimming under a slow drive. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(__dirname + '/../' + f, 'utf8');

function boot() {
  const context = vm.createContext({ console: { warn() {}, log() {} } });
  context.window = context;
  loadScript.run(read('js/vendor/three.min.js'), context);
  loadScript.run(read('js/shadow-stability.js'), context);
  const THREE = context.THREE;
  const sun = new THREE.DirectionalLight(0xfff1de, 3.0);
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.camera.left = -130; sun.shadow.camera.right = 130;
  sun.shadow.camera.top = 130; sun.shadow.camera.bottom = -130;
  sun.shadow.camera.near = 20; sun.shadow.camera.far = 320;
  return { RC: context.RC, THREE, sun };
}

/* the light-plane basis the snap uses, for checking its work */
function basis(THREE, sun) {
  const t = sun.target.position, p = sun.position;
  const d = t.clone().sub(p).normalize();
  const right = new THREE.Vector3(-d.z, 0, d.x);
  if (right.length() < 1e-6) right.set(1, 0, 0); else right.normalize();
  const up = new THREE.Vector3().crossVectors(d, right);
  return { d, right, up };
}

test('the snap holds sun and target on the texel grid without changing the light', () => {
  const { RC, THREE, sun } = boot();
  const s = 260 / 4096;
  /* as followSun places it: target on the player, sun back along dir */
  const dir = new THREE.Vector3(0.35, 0.8, -0.48).normalize();
  sun.target.position.set(1.234, 0, 5.678);
  sun.position.copy(sun.target.position).addScaledVector(dir, -140);
  const before = sun.target.position.clone();
  const dirBefore = sun.target.position.clone().sub(sun.position).normalize();
  assert.strictEqual(RC.shadowStability.snap(sun), true, 'off the grid, so it moves');
  const moved = sun.target.position.clone().sub(before);
  const { d, right, up } = basis(THREE, sun);
  assert.ok(Math.abs(moved.dot(d)) < 1e-9, 'offset lies in the light plane');
  assert.ok(Math.abs(moved.dot(right)) <= s / 2 + 1e-9, 'at most half a texel along right');
  assert.ok(Math.abs(moved.dot(up)) <= s / 2 + 1e-9, 'at most half a texel along up');
  const dirAfter = sun.target.position.clone().sub(sun.position).normalize();
  assert.ok(dirAfter.distanceTo(dirBefore) < 1e-9, 'light direction preserved');
  /* on the grid now: both light-plane coordinates are whole texels */
  const t = sun.target.position;
  assert.ok(Math.abs(t.dot(right) / s - Math.round(t.dot(right) / s)) < 1e-9, 'right on a texel');
  assert.ok(Math.abs(t.dot(up) / s - Math.round(t.dot(up) / s)) < 1e-9, 'up on a texel');
  /* idempotent: a second snap with no raw move changes nothing */
  const grid = sun.target.position.clone();
  assert.strictEqual(RC.shadowStability.snap(sun), false);
  assert.ok(sun.target.position.distanceTo(grid) < 1e-9, 'no move on the grid');
});

test('a slow drive under half a texel a tick keeps the same texel, so the map cannot swim', () => {
  const { RC, THREE, sun } = boot();
  const s = 260 / 4096;
  const dir = new THREE.Vector3(0.35, 0.8, -0.48).normalize();
  /* followSun on low: place from the player, then snap, every tick */
  function followSun(px, pz) {
    sun.target.position.set(px, 0, pz);
    sun.position.copy(sun.target.position).addScaledVector(dir, -140);
    RC.shadowStability.snap(sun);
  }
  followSun(0, 0);
  const first = sun.target.position.clone();
  const { d, right, up } = basis(THREE, sun);
  /* 40 ticks of 1 cm: the target staircases after the player in whole
     texels — on the grid after every tick, never between two cells, so a
     redraw that sees the same cell draws the same map */
  let prev = sun.target.position.clone();
  let steps = 0;
  for (let i = 1; i <= 40; i++) {
    followSun(i * 0.01, -i * 0.008);
    const t = sun.target.position;
    assert.ok(Math.abs(t.dot(right) / s - Math.round(t.dot(right) / s)) < 1e-9, 'on the grid, tick ' + i);
    assert.ok(Math.abs(t.dot(up) / s - Math.round(t.dot(up) / s)) < 1e-9, 'on the grid, tick ' + i);
    const hop = t.clone().sub(prev);
    if (hop.length() > 1e-12) {
      steps++;
      /* the in-plane part of every step is whole texels; motion along the
         light axis passes through untouched (the ortho projection is
         invariant along it) and never reaches the map */
      assert.ok(Math.abs(hop.dot(right) / s - Math.round(hop.dot(right) / s)) < 1e-9, 'whole texels along right');
      assert.ok(Math.abs(hop.dot(up) / s - Math.round(hop.dot(up) / s)) < 1e-9, 'whole texels along up');
    }
    prev = t.clone();
  }
  assert.ok(steps > 0, 'the light did follow the player in texel steps');
  /* a whole texel of travel along right steps the light exactly one texel */
  const step = right.clone().multiplyScalar(s);
  followSun(step.x, step.z);
  const hopped = sun.target.position.clone().sub(first);
  assert.ok(Math.abs(hopped.dot(d)) < 1e-9, 'the hop stays in the light plane');
  assert.ok(Math.abs(hopped.length() - s) < 1e-9, 'exactly one texel');
});

test('the texel step follows the map size and the camera span', () => {
  const { RC, THREE, sun } = boot();
  sun.shadow.mapSize.set(1024, 1024);
  const s = 260 / 1024;
  const dir = new THREE.Vector3(0.35, 0.8, -0.48).normalize();
  sun.target.position.set(0.01, 0, 0.02);
  sun.position.copy(sun.target.position).addScaledVector(dir, -140);
  RC.shadowStability.snap(sun);
  const { right, up } = basis(THREE, sun);
  const t = sun.target.position;
  assert.ok(Math.abs(t.dot(right) / s - Math.round(t.dot(right) / s)) < 1e-9, 'on the coarser grid');
  assert.ok(Math.abs(t.dot(up) / s - Math.round(t.dot(up) / s)) < 1e-9, 'on the coarser grid');
});

test('a light without a target or shadow is left alone', () => {
  const { RC, THREE } = boot();
  assert.strictEqual(RC.shadowStability.snap(null), false);
  assert.strictEqual(RC.shadowStability.snap({}), false);
  const bare = new THREE.DirectionalLight();
  bare.target = null;
  assert.strictEqual(RC.shadowStability.snap(bare), false, 'no target, no move, no throw');
  const alone = new THREE.DirectionalLight();
  alone.position.copy(alone.target.position);   /* zero-length direction */
  assert.strictEqual(RC.shadowStability.snap(alone), false, 'degenerate direction is safe');
});

test('the world holds the sun on the grid on low, after placing it', () => {
  const world = require('node:fs').readFileSync(__dirname + '/../js/world.js', 'utf8');
  assert.match(world, /function followSun\(\)[\s\S]*?sun\.target\.position\.set[\s\S]*?shadows === 'low'\) RC\.shadowStability\.snap\(sun\);\s*\}/);
});
