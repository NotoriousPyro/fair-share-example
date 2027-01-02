/* node --test real-car/test/*.test.js — gearboxes bought for his own cars. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game() {
  const context = {};
  context.window = context;
  vm.createContext(context);
  ['data/transmissions.js', 'vehicle-handling.js', 'transmission.js', 'tuning-parts.js'].forEach(f =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f), 'utf8'), context));
  const RC = context.RC, data = { carParts: {}, ownedCars: [
    { id: 'v', model: 'vehicles.van' }, { id: 'c', model: 'vehicles.coupe' }, { id: 'c2', model: 'vehicles.coupe' }] };
  let wallet = 20000;
  RC.save = { load: () => data, save() {}, wallet: () => wallet, spendWallet: n => { wallet -= n; } };
  return { RC, parts: RC.tuningParts, wallet: () => wallet };
}

test('a coupe takes the eight-speed, paid once, and goes back to stock free', () => {
  const g = game(), coupe = { name: 'coupe', userData: { handling: 'sports' } };
  const box = () => g.RC.transmission.of(coupe, g.parts.fitted('c').transmission);
  assert.strictEqual(box().ratios.length, 7);
  assert.ok(g.parts.fit('c', 'gearbox-road-8').ok);
  assert.strictEqual(box().ratios.length, 8);
  assert.strictEqual(g.parts.fitted('c2').transmission, undefined, 'the other coupe keeps its own');
  g.parts.remove('c', 'transmission');
  assert.strictEqual(box().ratios.length, 7);
  g.parts.fit('c', 'gearbox-road-8');
  assert.strictEqual(g.wallet(), 14800);

  /* driven flat out it uses all eight */
  const T = g.RC.transmission, run = T.create();
  let v = 0;
  const seen = new Set();
  for (let t = 0; t < 60; t += 0.02) {
    T.step(run, box(), 0.02, { road: v, wheel: v, throttle: 1, radius: 0.33 });
    seen.add(run.gear);
    v = Math.min(60, v + 2 * 0.02);
  }
  assert.strictEqual(seen.size, 8);
});

test('a gearbox made for another kind of car is refused and costs nothing', () => {
  const g = game();
  assert.deepStrictEqual({ ...g.parts.fit('own', 'gearbox-road-8') }, { ok: false, reason: 'Made for coupes', cost: 0 });
  assert.ok(g.parts.fit('v', 'gearbox-road-5').ok);
  assert.ok(!g.parts.fit('c', 'gearbox-road-5').ok);
  assert.strictEqual(g.wallet(), 16800);
});

test('the sedan keeps five gears until the CVT is bought, which never shifts', () => {
  const g = game(), sedan = { name: 'sedan', userData: {} }, T = g.RC.transmission;
  const box = () => T.of(sedan, g.parts.fitted('own').transmission);
  assert.strictEqual(box().ratios.length, 5);
  assert.ok(g.parts.fit('own', 'gearbox-cvt').ok);

  const run = T.create(), radius = 0.33;
  let v = 0, last = T.IDLE, jump = 0;
  function drive(seconds, throttle, speed) {
    for (let t = 0; t < seconds; t += 1 / 60) {
      const pull = T.step(run, box(), 1 / 60, { road: v, wheel: v, throttle, radius });
      assert.strictEqual(run.gear, 1);
      assert.strictEqual(run.shift, 0);
      assert.ok(pull <= box().pullLimit);
      jump = Math.max(jump, Math.abs(run.rpm - last));
      last = run.rpm;
      v = speed(v);
    }
  }
  drive(12, 1, x => x + 1.5 / 60);
  assert.ok(Math.abs(run.rpm - box().upRpm) < 300, 'floored it holds its revs: ' + run.rpm);
  assert.ok(run.ratio < box().ratios[0] && run.ratio > box().ratios[1]);
  drive(8, 0.2, x => x);
  assert.ok(run.rpm < 2800, 'a light foot lets the revs fall: ' + run.rpm);
  drive(20, 0, x => Math.max(0, x - 3 / 60));
  assert.ok(Math.abs(run.ratio - box().ratios[0]) < 0.05, 'ready to pull away again');
  assert.ok(jump < 150, 'the revs never jump: ' + jump);

  g.parts.remove('own', 'transmission');
  assert.strictEqual(box().ratios.length, 5);
});
