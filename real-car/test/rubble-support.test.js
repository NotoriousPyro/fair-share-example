/* node --test real-car/test/*.test.js — loose wall pieces rest on the
 * surfaces under their centres of mass, not on unrotated neighbours. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function game() {
  const context = { console, THREE };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(__dirname + '/../js/models/rubble-support.js', 'utf8'), context);
  context.RC.car = { groundHeight: () => 0 };
  return context.RC.models.rubbleSupport;
}
function piece(x, y, z, sx, sy, sz) {
  return { position: new THREE.Vector3(x, y, z), rotation: new THREE.Euler(),
    size: new THREE.Vector3(sx, sy, sz), velocity: new THREE.Vector3(), spin: new THREE.Vector3(),
    face: { axis: 0 }, row: 1, col: 1 };
}
function wall() {
  const body = new THREE.Object3D();
  body.userData = { size: { x: 30, z: 30 }, floorY: 0 };
  body.updateMatrixWorld(true);
  return { body, settled: new Map(), moving: [], timber: false };
}
function upAlignment(p) {
  const m = new THREE.Matrix4().makeRotationFromEuler(p.rotation).elements;
  return Math.max(Math.abs(m[1]), Math.abs(m[5]), Math.abs(m[9]));
}

test('support uses oriented thickness and the actual surface under the centre of mass', () => {
  const support = game(), w = wall();
  const board = piece(0, 2, 0, 2, 0.2, 0.2);
  board.rotation.z = Math.PI / 2;
  assert.ok(Math.abs(support.halfHeight(board) - 1) < 1e-9, 'a vertical board is two metres tall');
  assert.ok(Math.abs(support.support(w, board).y - 1) < 1e-9, 'it reaches the floor on its end');

  const base = piece(0, 0.25, 0, 1, 0.5, 1);
  base.rotation.y = Math.PI / 4;
  support.insert(w, base);
  const inside = piece(0, 1, 0, 0.2, 0.2, 0.2);
  assert.ok(Math.abs(support.support(w, inside).y - 0.6) < 1e-9, 'the top under its centre supports it');
  const outside = piece(0.6, 1, 0.6, 0.4, 0.2, 0.4);
  assert.ok(Math.abs(support.support(w, outside).y - 0.1) < 1e-9,
    'unrotated overlap is not support outside the turned top');

  const high = piece(0, 2, 0, 1, 1, 1);
  support.insert(w, high);
  assert.ok(Math.abs(support.support(w, inside).y - 0.6) < 1e-9,
    'a neighbour above the centre of mass cannot lift it');
});

test('debris from a collapsed course still supports and wakes', () => {
  const support = game(), w = wall(), base = piece(0, 0.25, 0, 1, 0.5, 1);
  base.removed = true; base.detached = true;       /* gone from the wall, not from the heap */
  support.insert(w, base);
  const top = piece(0, 1, 0, 0.2, 0.2, 0.2);
  assert.ok(Math.abs(support.support(w, top).y - 0.6) < 1e-9);
  assert.strictEqual(support.wake(w, new THREE.Vector3(0, 0.25, 0), new THREE.Vector3(1, 0, 0), 10), 1);
});

test('an unstable piece tips to a face and an edge supported piece slips instead of freezing', () => {
  const support = game(), p = piece(0, 0.5, 0, 1, 0.2, 1);
  p.rotation.z = 0.35;
  let rest = support.settle(p, { y: support.halfHeight(p), other: null, edge: Infinity }, 1 / 60);
  assert.strictEqual(rest.sleep, false);
  assert.notStrictEqual(p.rotation.z, 0, 'sleep does not straighten it in one frame');
  for (let i = 0; i < 180 && !rest.sleep; i++) {
    rest = support.settle(p, { y: support.halfHeight(p), other: null, edge: Infinity }, 1 / 60);
  }
  assert.strictEqual(rest.sleep, true, 'it reaches a stable face');
  assert.ok(upAlignment(p) > 0.94, 'a real face is down, rather than an arbitrary Euler reset');

  const edge = piece(0, 0.1, 0, 0.2, 0.2, 0.2), other = piece(0, 0, 0, 1, 0.2, 1);
  rest = support.settle(edge, { y: 0.2, other, edge: 0.001 }, 1 / 60);
  assert.strictEqual(rest.sleep, false);
  assert.ok(rest.slide.length() > 0, 'the centre of mass slides off the edge');
});

test('repeat impacts wake only nearby sleeping fragments and keep a local budget', () => {
  const support = game(), w = wall(), p = piece(0, 0.2, 0, 0.4, 0.2, 0.4);
  support.insert(w, p);
  const count = support.wake(w, new THREE.Vector3(0.2, 0.2, 0), new THREE.Vector3(1, 0, 0), 10);
  assert.strictEqual(count, 1);
  assert.strictEqual(w.moving.length, 1);
  assert.strictEqual(p.sleeping, false);
  assert.ok(p.velocity.length() > 0 && p.spin.length() > 0, 'the old fragment receives the new blow');
  support.insert(w, p);                           /* it has settled after the first blow */
  assert.strictEqual(support.wake(w, p.position.clone(), new THREE.Vector3(1, 0, 0), 10), 1,
    'a returning blow wakes the same fragment again');
  assert.strictEqual(support.wake(w, new THREE.Vector3(100, 0, 100), new THREE.Vector3(1, 0, 0), 10), 0);

  const busy = wall();
  for (let i = 0; i < 50; i++) support.insert(busy, piece((i % 5) * 0.05, 0.2, Math.floor(i / 5) * 0.05,
    0.2, 0.2, 0.2));
  assert.ok(support.wake(busy, new THREE.Vector3(), new THREE.Vector3(1, 0, 0), 20) <= 32,
    'one impact does not wake an unbounded pile');
  assert.ok(busy.moving.length <= 32);
});

test('only cut-off slivers are discarded, with ordinary thickness and small chunks kept', () => {
  const support = game();
  assert.strictEqual(support.stray(piece(0, 0, 0, 0.05, 0.143, 0.14)), true, 'a narrow cut edge');
  assert.strictEqual(support.stray(piece(0, 0, 0, 1.1, 0.01, 0.14)), true, 'a long red-thin strip');
  assert.strictEqual(support.stray(piece(0, 0, 0, 0.25, 0.083, 0.14)), false, 'an ordinary brick');
  assert.strictEqual(support.stray(piece(0, 0, 0, 1.12, 0.143, 0.14)), false, 'a whole board');
  assert.strictEqual(support.stray(piece(0, 0, 0, 0.05, 0.05, 0.14)), false, 'a small chunk, not a sliver');
});
