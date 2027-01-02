/* node --test real-car/test/*.test.js — a road block stays in the road until
 * nobody can see it go. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const window = { RC: {} };
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/roadblock-lifetime.js', 'utf8'),
  { window, RC: window.RC });
const life = window.RC.roadblockLifetime;
const rb = { x: 0, z: 0, fx: 0, fz: -1, born: 0 };

test('a block just passed stays, whichever way the player looks or drives', () => {
  assert.ok(!life.removable(rb, [{ x: 0, z: -100 }], []));
  assert.ok(!life.removable(rb, [{ x: 0, z: 100 }], []));
});

test('it stays while a friend can see it or a police car is coming up to it', () => {
  const far = { x: 0, z: -400 };
  assert.ok(!life.removable(rb, [far, { x: 50, z: 0 }], []));
  assert.ok(!life.removable(rb, [far], [{ x: 0, z: 80 }]));
  assert.ok(life.removable(rb, [far], [{ x: 0, z: -390 }]));
});

test('one placed far ahead of him waits for him while the chase lasts', () => {
  const ahead = { x: 0, z: 300 };
  assert.ok(!life.removable(rb, [ahead], [], true));
  assert.ok(life.removable(rb, [ahead], [], false), 'the chase is over');
  assert.ok(life.removable(rb, [{ x: 0, z: 500 }], [], true), 'he went elsewhere');
});

test('a passed block does not stop the next one, and none is put on top of it', () => {
  assert.ok(!life.due([rb], { x: 0, z: 100 }, 10), 'still ahead of him');
  assert.ok(life.due([rb], { x: 0, z: 100 }, 50), 'he never came');
  assert.ok(life.due([rb], { x: 0, z: -100 }, 10), 'behind him');
  assert.ok(!life.due([rb, rb, rb, rb], { x: 0, z: -100 }, 10), 'enough cars out');
  assert.ok(!life.room([rb], { x: 0, z: -10 }));
  assert.ok(life.room([rb], { x: 0, z: -200 }));
});

test('a pair of block cars opens for the police once he is through', () => {
  const car = side => ({ x: 3 * side, z: 0, fx: 0, fz: -1, born: 0,
    mesh: { position: { x: 3 * side, z: 0 } }, aside: { x: side, z: 0, gone: 0 } });
  const a = car(1), b = car(-1), police = [{ x: 0, z: 12 }];
  life.open(a, { x: 0, z: 20 }, police, 1);
  assert.strictEqual(a.x, 3, 'shut while he is still to come');
  life.open(a, { x: 0, z: -50 }, [], 1);
  assert.strictEqual(a.x, 3, 'and while no police want through');
  for (let i = 0; i < 40; i++) [a, b].forEach(c => life.open(c, { x: 0, z: -50 }, police, 0.1));
  assert.ok(a.mesh.position.x - b.mesh.position.x > 10, 'room for a car between them');
});
