/* node --test — a ruin's copy of the furnished rooms stays in view while a
 * newer one is made, is replaced in one step and goes with a repair. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function load(withUpper) {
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
  let upper = null, hidden = null;
  if (withUpper) {
    /* a furnished upper floor stands on its own height, as upper-rooms.js
       builds it, and a floor not ready yet stays hidden */
    upper = new THREE.Group();
    upper.name = 'upper-home-1';
    upper.position.y = 3.1;
    upper.add(new THREE.Mesh(new THREE.BoxGeometry()), new THREE.Mesh(new THREE.BoxGeometry()));
    hidden = new THREE.Group();
    hidden.visible = false;
    hidden.add(new THREE.Mesh(new THREE.BoxGeometry()));
    inside.add(upper, hidden);
    /* out of sight from the street, as homes.js leaves it, and one thing taken */
    const unseen = upper.children[1], taken = new THREE.Mesh(new THREE.BoxGeometry());
    unseen.visible = taken.visible = false;
    upper.add(taken);
    upper.fittings = [{ item: unseen }, { item: taken }];
    upper.userData.valuables = [{ object: taken }];
  }
  scene.add(body, inside);
  inside.updateMatrixWorld(true);
  const f = { body, inside, kept: new Map() };
  const finish = () => { while (f.cutting) rooms.step(f, Infinity); };
  const shown = () => scene.children.filter(o => o.name === 'exposed-inside');
  return { rooms, f, finish, shown, upper, hidden,
    closed: () => closed, disposed: () => disposed };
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

test('the live rooms step aside in the same frame the copy takes their place', () => {
  const { rooms, f, finish, shown } = load(true);
  f.inside.visible = true;
  rooms.request(f, []);
  finish();
  assert.ok(shown()[0], 'the copy is shown');
  assert.strictEqual(f.inside.visible, false,
    'the live inside is hidden at publication, not a frame later');
});

test('every furnished floor is staged, upper groups at their own height', () => {
  const { rooms, f, finish, shown, upper, hidden } = load(true);
  rooms.request(f, []);
  finish();
  const copy = shown()[0];
  assert.ok(copy, 'the copy is shown');
  /* ground floor's two meshes and the upper floor's two, at its height */
  assert.strictEqual(copy.children.length, 4, 'both floors, with what is only out of sight, without what was taken');
  const raised = copy.children.filter(m => Math.abs(m.matrix.elements[13] - 3.1) < 1e-6);
  assert.strictEqual(raised.length, 2, 'the upper floor keeps its own height');
  assert.ok(!copy.children.some(m => m.userData.source.parent === hidden),
    'a floor whose group is hidden stays out of the copy');
  /* the upper floor goes with a later replacement and with a repair */
  rooms.request(f, []);
  finish();
  assert.strictEqual(shown()[0].children.length, 4, 'the newer copy has every floor too');
  rooms.release(f);
  assert.strictEqual(shown().length, 0);
});
