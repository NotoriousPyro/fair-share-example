/* node --test real-car/test/*.test.js — only a car the police saw go into
 * the garage stays known to them after a new colour. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function town() {
  const context = { THREE };
  context.window = context;
  vm.createContext(context);
  ['data/pois.js', 'garage-sighting.js'].forEach(f =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
  const RC = context.RC, mesh = {}, bay = RC.data.pois.garage.building;
  const t = { RC, stars: 3, inView: () => false, pardoned: 0 };
  RC.car = { mesh, state: { pos: new THREE.Vector3() } };
  RC.player = { state: { mode: 'driving' } };
  RC.police = { wantedOf: () => t.stars, watches: p => t.inView(p.x - bay.x),
    pardon: () => { t.pardoned++; t.stars = 0; } };
  let dx = -12;
  /* metres east of the building's middle, in line with the open bay */
  t.drive = to => {
    while (Math.abs(to - dx) > 1e-6) {
      dx += Math.max(-0.3, Math.min(0.3, to - dx));
      RC.car.state.pos.set(bay.x + dx, 0, bay.z - 2.9);
      RC.garageSighting.update(0.05);
    }
  };
  t.paint = () => RC.garageSighting.respray([1, 0, 0], [0, 0, 1]);
  return t;
}

test('unseen: a new colour clears the stars, once', () => {
  const t = town();
  t.drive(0);
  assert.strictEqual(t.RC.garageSighting.respray([1, 0, 0], [1, 0, 0]), false, 'same colour');
  assert.strictEqual(t.paint(), true);
  t.stars = 2;
  assert.strictEqual(t.paint(), false, 'not twice in one visit');
  assert.strictEqual(t.pardoned, 1);
});

test('seen going through the door: they remember, until a later unseen visit', () => {
  const t = town();
  t.inView = dx => dx < -4;          /* nothing of it once it is inside */
  t.drive(0);
  assert.strictEqual(t.RC.garageSighting.visit().witnessed, true);
  assert.strictEqual(t.paint(), false);
  t.inView = () => false;
  t.drive(-12);
  t.drive(0);
  assert.strictEqual(t.paint(), true);
});

test('seen out on the road, or driving past, does not count', () => {
  const t = town();
  t.inView = dx => dx < -8;
  t.drive(0);
  assert.strictEqual(t.paint(), true);
});

test('a car that never came through the door gets nothing', () => {
  const t = town();
  t.drive(-6);
  assert.strictEqual(t.paint(), false);
});

test('walking back to the parked car in front of them gives it away', () => {
  const t = town(), bay = t.RC.data.pois.garage.building;
  t.stars = 0;
  t.drive(0);
  t.RC.player.state = { mode: 'foot', pos: new THREE.Vector3(bay.x - 6, 0, bay.z - 2.9) };
  t.stars = 2;                       /* something he did outside */
  t.inView = () => true;
  t.RC.garageSighting.update(0.2);
  t.inView = () => false;
  t.RC.player.state = { mode: 'driving' };
  assert.strictEqual(t.paint(), false);
});
