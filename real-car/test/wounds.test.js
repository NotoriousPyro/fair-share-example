/* node --test real-car/test/ — what a bullet does to a body. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const THREE = require('../js/vendor/three.min.js');
global.window = global;
global.THREE = THREE;
require('../js/wounds.js');
const wounds = window.RC.wounds;

/* A posed figure facing -Z: the game's bone names, a solid on each bone. */
function figure() {
  const root = new THREE.Group(), bones = {};
  function bone(name, parent, x, y) {
    const b = bones[name] = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, 0);
    parent.add(b);
    return b;
  }
  function flesh(b, w, h, d, y) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d));
    mesh.position.y = y;
    b.add(mesh);
  }
  const spine = bone('spine', root, 0, 0.9);
  flesh(spine, 0.32, 0.54, 0.2, 0.26);
  flesh(spine, 0.18, 0.22, 0.2, 0.68);
  for (const [s, x] of [['l', -1], ['r', 1]]) {
    const arm = bone('arm-' + s, spine, x * 0.22, 0.5);
    flesh(arm, 0.09, 0.3, 0.09, -0.15);
    flesh(bone('elbow-' + s, arm, 0, -0.3), 0.08, 0.3, 0.08, -0.15);
    const leg = bone('leg-' + s, root, x * 0.09, 0.9);
    flesh(leg, 0.13, 0.43, 0.13, -0.22);
    const knee = bone('knee-' + s, leg, 0, -0.44);
    flesh(knee, 0.11, 0.42, 0.11, -0.21);
    bone('foot-' + s, knee, 0, -0.42);
  }
  root.position.set(3, 0, -8);
  root.rotation.y = 0.7;
  root.updateMatrixWorld(true);
  return { root, bones };
}

/* fired from in front at a point of the figure's own space */
function shoot(f, x, y) {
  const from = f.root.localToWorld(new THREE.Vector3(x, y, -4));
  const dir = f.root.localToWorld(new THREE.Vector3(x, y, 0)).sub(from).normalize();
  const hit = new THREE.Raycaster(from, dir).intersectObject(f.root, true)[0];
  if (!hit) return null;
  const at = wounds.locate(f.root, hit.point, dir);
  return at.part + (at.side || '');
}

test('the part struck is the nearest of the posed body', () => {
  const f = figure();
  assert.equal(shoot(f, 0, 1.6), 'head');
  assert.equal(shoot(f, -0.04, 1.24), 'heart');
  assert.equal(shoot(f, 0.08, 1.24), 'torso', 'the right of the chest');
  assert.equal(shoot(f, -0.04, 1.0), 'torso');
  assert.equal(shoot(f, -0.22, 1.2), 'armL');
  assert.equal(shoot(f, 0.22, 0.95), 'armR');
  assert.equal(shoot(f, -0.09, 0.6), 'legL');
  assert.equal(shoot(f, 0.09, 0.2), 'legR');
  assert.equal(shoot(f, 0.6, 1.2), null, 'a miss stays a miss');
  f.bones['arm-r'].rotation.z = Math.PI / 2;
  f.root.updateMatrixWorld(true);
  assert.equal(shoot(f, 0.62, 1.4), 'armR', 'a raised arm is where it now is');
});

function seeded(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function tally(part, extra) {
  const random = seeded(7), count = { wounded: 0, down: 0, dead: 0 };
  for (let i = 0; i < 2000; i++) {
    const state = wounds.create();
    wounds.resolve(state, Object.assign({ part }, extra), random);
    count[state.outcome]++;
  }
  return count;
}

test('head and heart kill most, the body varies, limbs are survived', () => {
  const head = tally('head'), heart = tally('heart'), body = tally('torso'), arm = tally('arm'), leg = tally('leg');
  assert(head.dead > 1600 && heart.dead > 1400);
  assert(body.dead > 0 && body.down > 500 && body.wounded > 700);
  assert.equal(arm.dead + leg.dead, 0);
  assert(arm.wounded > 1800 && leg.wounded > 1700);
  assert.equal(tally('head', { armoured: true }).dead, 0, 'a helmet saves');
  assert(tally('torso', { direct: 0 }).wounded > 1700, 'a graze');
});

test('wounds add up, bleed and stop bleeding with aid', () => {
  const state = wounds.create(), never = () => 0.999;
  wounds.resolve(state, { part: 'arm', side: 'L' }, never);
  assert.equal(state.outcome, 'wounded');
  assert.equal(wounds.advance(state, 600), null, 'one arm does not bleed him out');
  for (let i = 0; i < 4; i++) wounds.resolve(state, { part: 'leg', side: 'R' }, never);
  assert.equal(state.outcome, 'down', 'repeat hits bring him down');
  wounds.resolve(state, { part: 'torso' }, never);
  wounds.resolve(state, { part: 'torso' }, never);
  assert.equal(state.outcome, 'dead');
  wounds.resolve(state, { part: 'arm' }, never);
  assert.equal(state.outcome, 'dead', 'the dead stay dead');

  const bleeding = wounds.create();
  wounds.resolve(bleeding, { part: 'torso' }, never);
  assert.equal(wounds.advance(bleeding, 20), null);
  const so = bleeding.bleed;
  assert(so > 0);
  wounds.stop(bleeding);
  wounds.advance(bleeding, 100);
  assert.equal(bleeding.bleed, so);
  const untreated = wounds.create();
  wounds.resolve(untreated, { part: 'torso' }, never);
  assert.equal(wounds.advance(untreated, 100), 'down');
  assert.equal(wounds.advance(untreated, 100), null, 'told once');
});

test('a body already hurt dies easier', () => {
  const fresh = seeded(11), hurt = seeded(11);
  let freshDead = 0, hurtDead = 0;
  for (let i = 0; i < 2000; i++) {
    const a = wounds.create();
    wounds.resolve(a, { part: 'torso' }, fresh);
    if (a.outcome === 'dead') freshDead++;
    const b = wounds.create();
    wounds.resolve(b, { part: 'torso' }, () => 0.999);   /* one existing wound */
    wounds.resolve(b, { part: 'torso' }, hurt);
    if (b.outcome === 'dead') hurtDead++;
  }
  assert(hurtDead > freshDead + 50, 'existing wounds raise the risk: ' + freshDead + ' vs ' + hurtDead);
});
