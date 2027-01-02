'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(extra) {
  const lamps = [], brakes = [];
  const RC = Object.assign({ police: { signal: (mesh, phase, on) => lamps.push(on) },
    traffic: { lightBrakes: (v, on) => brakes.push([v, on]) } }, extra);
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/lan/vehicle-visuals.js'), 'utf8'),
    { window: { RC }, RC });
  return { visuals: RC.lanVehicleVisuals, lamps, brakes, RC };
}

const wheel = front => ({ userData: { front, radius: 0.5 },
  rotation: { x: 0, y: 0, order: 'XYZ', reorder(o) { this.order = o; } } });
const cruiser = () => ({ userData: { wheels: [wheel(true), wheel(true), wheel(false), wheel(false)] } });

test('a driver\'s siren, steering and reversing reach the friend\'s copy', () => {
  const { visuals, lamps } = load();
  const mine = cruiser();
  mine.userData.sirenActive = true;
  mine.userData.wheels[0].rotation.y = 0.4;
  const row = new Array(10).fill(0).concat(visuals.fields(mine, true, -5));
  const car = { mesh: cruiser(), row, at: 1000 };
  for (let i = 0; i < 60; i++) visuals.update(car, 2, 1 / 60, 1000);
  const w = car.mesh.userData.wheels;
  assert.ok(Math.abs(w[0].rotation.y - 0.4) < 0.01, 'front wheels steer');
  assert.strictEqual(w[2].rotation.y, 0, 'rear wheels do not');
  assert.ok(Math.abs(w[2].rotation.x - 10) < 0.01, 'rolling backwards, 5 m on a 0.5 m wheel');
  assert.strictEqual(car.mesh.userData.sirenActive, true);
  assert.strictEqual(lamps.at(-1), true);

  visuals.update(car, 2, 1, 5000);                      /* nothing heard for a while */
  assert.ok(Math.abs(w[2].rotation.x - 10) < 0.01);

  row[10] = 0;                                          /* siren off */
  visuals.update(car, 2, 1 / 60, 1000);
  assert.strictEqual(car.mesh.userData.sirenActive, false);
  assert.strictEqual(lamps.at(-1), false);
  assert.deepStrictEqual(Array.from(visuals.fields(mine, false, 3)), [0, 400, 0]);
});

test('the driver\'s brake lamps ride on bit 1 next to the siren on bit 0', () => {
  const { visuals } = load({ car: { braking: () => true } });
  const mine = cruiser();
  assert.deepStrictEqual(Array.from(visuals.fields(mine, true, 0)), [2, 0, 0],
    'braking alone: bit 1, no siren');
  mine.userData.sirenActive = true;
  assert.deepStrictEqual(Array.from(visuals.fields(mine, true, 0)), [3, 0, 0], 'both lamps');
  assert.deepStrictEqual(Array.from(visuals.fields(mine, false, 0)), [0, 0, 0],
    'a car left standing says nothing, so no lamp stays on after him');
  const released = load({ car: { braking: () => false } });
  assert.deepStrictEqual(Array.from(released.visuals.fields(cruiser(), true, 0)), [0, 0, 0]);
  const noCar = load();
  assert.deepStrictEqual(Array.from(noCar.visuals.fields(cruiser(), true, 0)), [0, 0, 0],
    'without car.js there is no brake state to send');
});

test('a friend braking brightens his tail lamps and never lights a siren', () => {
  const { visuals, lamps, brakes } = load();
  const car = { mesh: cruiser(), row: new Array(13).fill(0), at: 1000 };
  car.row[10] = 2;                                   /* braking alone */
  visuals.update(car, 2, 1 / 60, 1000);
  assert.deepStrictEqual(brakes.map(b => b[1]), [true], 'tail lamps brighten');
  assert.strictEqual(brakes[0][0], car, 'on his own copy, so the lamps are his');
  assert.strictEqual(lamps.length, 0, 'braking alone never calls the siren');
  assert.ok(!car.mesh.userData.sirenActive, 'no siren state either');
  visuals.update(car, 2, 1 / 60, 1016);
  assert.strictEqual(brakes.length, 1, 'written on a change only');
  car.row[10] = 0;                                   /* pedal released */
  visuals.update(car, 2, 1 / 60, 1032);
  assert.deepStrictEqual(brakes.map(b => b[1]), [true, false], 'dim when he releases');
  car.row[10] = 3;                                   /* siren and brake together */
  visuals.update(car, 2, 1 / 60, 1048);
  assert.deepStrictEqual(brakes.map(b => b[1]), [true, false, true]);
  assert.strictEqual(lamps.at(-1), true, 'the siren still runs on bit 0');
  car.row[10] = 1;                                   /* siren alone */
  visuals.update(car, 2, 1 / 60, 1064);
  assert.deepStrictEqual(brakes.map(b => b[1]), [true, false, true, false],
    'the siren alone does not brake');
  assert.strictEqual(lamps.at(-1), true);
});

test('a wreck keeps its lamps dark, and a row without the flags does nothing', () => {
  const { visuals, lamps, brakes } = load();
  const car = { mesh: cruiser(), row: new Array(13).fill(0), at: 1000 };
  car.row[10] = 3;
  visuals.update(car, 2, 1 / 60, 1000);
  assert.deepStrictEqual(brakes.map(b => b[1]), [true]);
  car.burnt = {};                                    /* it blew up */
  visuals.update(car, 2, 1 / 60, 1016);
  assert.deepStrictEqual(brakes.map(b => b[1]), [true, false], 'a wreck stays dark');
  assert.strictEqual(lamps.at(-1), false, 'and silent');
  const old = { mesh: cruiser(), row: new Array(10).fill(0), at: 1000 };
  visuals.update(old, 2, 1 / 60, 1000);              /* a row predating the flags */
  assert.strictEqual(brakes.length, 2, 'nothing lights from a missing field');
  assert.strictEqual(lamps.length, 2, 'no siren either — the second call put it out');
});
