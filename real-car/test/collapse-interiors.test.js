/* node --test — a ruin's copy of the furnished rooms stays in view while a
 * newer one is made, is replaced in one step and goes with a repair. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function load() {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/collapse-interiors.js', 'utf8'),
    { window, RC: window.RC, THREE, performance: { now: () => 0 } });
  let closed = 0, disposed = 0;
  const rooms = window.RC.models.collapseInteriors.create({
    *carve() {
      try { yield; yield; } finally { closed++; }
      const keep = new THREE.BoxGeometry(), dispose = keep.dispose.bind(keep);
      keep.dispose = () => { disposed++; dispose(); };
      return { keep, took: new THREE.BoxGeometry() };
    },
    *bent() { return null; },
    hang() {}, drop() {},
    publish: (body, work) => work()
  });
  const scene = new THREE.Scene(), body = new THREE.Object3D(), inside = new THREE.Group(), floor = new THREE.Group();
  floor.add(new THREE.Mesh(new THREE.BoxGeometry()), new THREE.Mesh(new THREE.BoxGeometry()));
  inside.add(floor);
  scene.add(body, inside);
  const f = { body, inside, kept: new Map() };
  const finish = () => { while (f.cutting) rooms.step(f, Infinity); };
  const shown = () => scene.children.filter(o => o.name === 'exposed-inside');
  return { rooms, f, finish, shown, closed: () => closed, disposed: () => disposed };
}

test('the copy in view stays until the newer one is whole, through a second hit', () => {
  const { rooms, f, finish, shown, closed, disposed } = load();
  rooms.request(f, []);
  finish();
  const first = f.real;
  rooms.request(f, []);
  rooms.step(f, 0);
  assert.deepStrictEqual(shown(), [first], 'while the next is pending');
  const before = closed();
  rooms.request(f, []);                          /* hit again before it is up */
  assert.strictEqual(closed(), before + 1, 'the stale work is let go');
  rooms.step(f, 0);
  assert.deepStrictEqual(shown(), [first]);
  finish();
  assert.strictEqual(shown().length, 1);
  assert.notStrictEqual(shown()[0], first, 'replaced in one step');
  assert.strictEqual(disposed(), 2, 'the old copy is freed');
});

test('a repair leaves nothing shown or pending', () => {
  const { rooms, f, finish, shown } = load();
  rooms.request(f, []);
  finish();
  rooms.request(f, []);
  rooms.step(f, 0);
  rooms.release(f);
  assert.strictEqual(shown().length, 0);
  assert.ok(!f.cutting && !f.real);
});
