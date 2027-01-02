'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const loadScript = require('./helpers/load-script.js');

function game(store) {
  const window = { localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  } };
  window.window = window;
  const context = vm.createContext(window);
  for (const file of ['save', 'tuning-parts', 'tuning-turbo']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  return window.RC;
}

const car = { id: '7', model: 'vehicles.van', name: 'Van', x: 0, z: 0, rotationY: 0 };

test('each car keeps its own parts, refits them free and over a reload', () => {
  const store = {};
  let RC = game(store);
  RC.save.saveOwnedCar(car);
  RC.save.addWallet(20000);
  const parts = RC.tuningParts;

  assert.match(parts.fit('own', 'turbo-stage-1').reason, /turbo conversion/);
  assert.strictEqual(parts.fit('7', 'tyres-race').reason, 'Not made for this car');
  assert.strictEqual(parts.fit('own', 'turbo-conversion').cost, 5500);
  /* cooling comes before even the first stage */
  assert.match(parts.fit('own', 'turbo-stage-1').reason, /intercooler/);
  assert.strictEqual(parts.fit('own', 'intercooler-sports').cost, 1150);
  assert.strictEqual(parts.fit('own', 'turbo-stage-1').cost, 800);
  assert.strictEqual(parts.fit('7', 'tyres-sports').cost, 900);
  assert.strictEqual(parts.fitted('7').turbo, undefined);
  assert.strictEqual(parts.fitted('own').tyres, undefined);

  /* without the conversion the cooler and the stage come off; all stay owned */
  parts.remove('own', 'turbo');
  assert.strictEqual(parts.fitted('own').stage, undefined);
  assert.strictEqual(parts.fitted('own').intercooler, undefined);
  const money = RC.save.wallet();
  assert.strictEqual(parts.fit('own', 'turbo-conversion').cost, 0);
  assert.strictEqual(parts.fit('own', 'intercooler-sports').cost, 0);
  assert.strictEqual(parts.fit('own', 'turbo-stage-1').cost, 0);
  assert.strictEqual(RC.save.wallet(), money);

  RC = game(store);
  assert.strictEqual(RC.tuningParts.fitted('own').stage, 'turbo-stage-1');
  assert.strictEqual(RC.tuningParts.fitted('7').tyres, 'tyres-sports');
  assert.ok(RC.tuningParts.performance('own').accel > 1.1);
  assert.strictEqual(RC.tuningParts.performance('7').accel, 1);
});

test('a new player can buy the basics, and a kit asks only for what the car lacks', () => {
  const RC = game({}), parts = RC.tuningParts, start = RC.save.wallet();
  for (const id of ['filter-sports', 'pads-sports']) assert.ok(parts.part(id).price <= start, id);
  assert.strictEqual(parts.fit('own', 'turbo-conversion').reason, 'Need $5500');
  assert.strictEqual(RC.save.wallet(), start);

  RC.save.addWallet(20000);
  const ecu = parts.part('ecu-sports').price, exhaust = parts.part('exhaust-sports').price;
  assert.strictEqual(parts.kit('own', 'engine').cost, ecu + exhaust);
  parts.fit('own', 'ecu-sports');
  const money = RC.save.wallet();
  assert.strictEqual(parts.fitKit('own', 'engine').cost, exhaust, 'the fitted part is not billed again');
  assert.strictEqual(RC.save.wallet(), money - exhaust);
});

test('old upgrade tiers become parts once, free, keeping plate and damage', () => {
  const store = { 'real-car-v1': JSON.stringify({ wallet: 35, ownedCars: [car],
    garage: { damage: 40, engine: 2, handling: 1, plate: 'KID 1' } }) };
  let RC = game(store);
  for (const id of ['own', '7']) {
    const p = RC.tuningParts.performance(id);
    assert.ok(Math.abs(p.accel - 1.16) < 1e-9 && Math.abs(p.speed - 1.16) < 1e-9);
    assert.strictEqual(p.parts.tyres, 'tyres-sports');
  }
  RC = game(store);
  assert.strictEqual(RC.tuningParts.kit('own', 'engine').tier, 2);
  assert.strictEqual(RC.tuningParts.kit('own', 'handling').cost, 1800);
  assert.strictEqual(RC.save.wallet(), 35);
  const g = RC.save.load().garage;
  assert.deepStrictEqual([g.damage, g.plate, g.engine, g.handling], [40, 'KID 1', 0, 0]);
});

test('out of the car, the garage still serves the car he stepped out of', () => {
  const RC = game({});
  RC.save.saveOwnedCar(car);
  const state = { mode: 'driving', car: { kind: 'parked',
    entry: { edgeId: 'dealership', t: '7', owned: true } } };
  RC.player = { state };
  assert.strictEqual(RC.tuningParts.current(), '7');
  Object.assign(state, { mode: 'foot', car: null });
  assert.strictEqual(RC.tuningParts.current(), '7');
  Object.assign(state, { mode: 'driving', car: { kind: 'traffic' } });
  assert.strictEqual(RC.tuningParts.current(), null);
  Object.assign(state, { mode: 'foot', car: null });
  assert.strictEqual(RC.tuningParts.current(), '7');
});
