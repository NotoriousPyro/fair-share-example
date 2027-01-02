/* node --test real-car/test/*.test.js — setting up a race gearbox: what may be
 * set, that the car changes gear where it was set to, and what a shorter
 * final drive does. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function garage() {
  const context = {};
  context.window = context;
  vm.createContext(context);
  ['data/tuning', 'data/transmissions', 'vehicle-handling', 'transmission', 'transmission-setup',
    'tuning-parts', 'workshop-gearing-chart']
    .forEach(f => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), context));
  const RC = context.RC, data = { carParts: {}, ownedCars: [] };
  RC.vehicleHandling.of = () => RC.vehicleHandling.PROFILES.sedan;
  RC.save = { load: () => data, save() {}, wallet: () => 20000, spendWallet: () => true };
  return RC;
}

const R = 0.33, ID = 'gearbox-race-6';
const plain = value => JSON.parse(JSON.stringify(value));

/* full throttle from rest, the wheels gripping: the revs of each upshift */
function upshifts(RC, box) {
  const run = RC.transmission.create(), at = [];
  for (let v = 0, i = 0; i < 6000 && run.gear < box.ratios.length; i++) {
    const gear = run.gear;
    RC.transmission.step(run, box, 1 / 60, { road: v, wheel: v, throttle: 1, radius: R });
    if (run.gear > gear) at.push(RC.transmission.rpm(box, gear, v, R));
    v += 2 / 60;
  }
  return at;
}

test('the car changes up at the revs that were set, and takes the time set', () => {
  const RC = garage(), box = RC.data.gearboxes[ID];
  const set = RC.transmission.of(null, ID, { upRpm: 4500, shiftTime: 0.3 });
  assert.strictEqual(set.shiftTime, 0.3);
  const shifts = upshifts(RC, set);
  assert.strictEqual(shifts.length, box.ratios.length - 1);
  shifts.slice(1).forEach(rpm => assert.ok(Math.abs(rpm - 4500) < 100, 'shifted at ' + rpm));
});

test('a shorter final drive turns the engine faster and pulls harder, a road box takes none', () => {
  const RC = garage(), sold = RC.data.gearboxes[ID];
  const short = RC.transmission.of(null, ID, { final: sold.final + 0.5 });
  assert.ok(RC.transmission.rpm(short, 6, 30, R) > RC.transmission.rpm(sold, 6, 30, R));
  const pull = box => RC.transmission.step(Object.assign(RC.transmission.create(), { gear: 3, rpm: 4000 }),
    box, 1 / 60, { road: 20, wheel: 20, throttle: 1, radius: R });
  assert.ok(pull(short) > pull(sold) * 1.05);
  assert.strictEqual(RC.transmission.of(null, 'gearbox-road-6', { final: 6 }).final,
    RC.data.gearboxes['gearbox-road-6'].final);
  RC.data.transmissions.sedan = { accel() {} };
  assert.strictEqual(RC.transmission.of(null, ID, { final: 6 }), RC.data.transmissions.sedan,
    'a vehicle with its own engine keeps its box');
});

test('ratios stay descending and a downshift stays under where an upshift lands', () => {
  const RC = garage(), setup = RC.transmissionSetup, box = RC.data.gearboxes[ID];
  let v = setup.values(box);
  v = setup.set(box, v, 'ratios', 2, 99);
  assert.ok(v.ratios[2] < v.ratios[1]);
  v = setup.set(box, v, 'ratios', 2, 0);
  assert.ok(v.ratios[2] > v.ratios[3]);
  v = setup.set(box, v, 'downRpm', null, 9000);
  v = setup.set(box, v, 'upRpm', null, 0);
  const lands = Math.min(...v.ratios.slice(1).map((r, i) => r / v.ratios[i])) * v.upRpm;
  assert.ok(v.downRpm < lands, v.downRpm + ' under ' + lands);
  assert.strictEqual(setup.set(box, v, 'upRpm', null, 9000).upRpm, RC.transmission.REDLINE - 200);
  assert.deepStrictEqual(plain(setup.clean(box, { ratios: [1, 2, 3, 4, 5, 6], final: 'x' })),
    plain(setup.values(box)));
});

test('gearing is kept for each car and box, and only for a fitted race box', () => {
  const RC = garage(), parts = RC.tuningParts, values = RC.transmissionSetup.values(RC.data.gearboxes[ID]);
  values.final = 5.8;
  assert.strictEqual(parts.setGearing('own', values), false);
  parts.fit('own', ID);
  assert.strictEqual(parts.setGearing('own', values), true);
  parts.fit('own', 'gearbox-road-6');
  assert.strictEqual(parts.setGearing('own', values), false);
  assert.strictEqual(parts.gearing('own', 'gearbox-road-6'), null);
  parts.fit('own', ID);
  assert.strictEqual(parts.gearing('own', ID).final, 5.8);
  parts.setGearing('own', null);
  assert.strictEqual(parts.gearing('own', ID), null);
});

test('the chart changes gear where the box does and shows the revs dropping', () => {
  const RC = garage(), box = RC.data.gearboxes[ID], chart = RC.workshopGearingChart;
  const first = chart.shifts(box, R)[0];
  assert.strictEqual(first.rpm, box.upRpm);
  assert.ok(Math.abs(first.lands - box.upRpm * box.ratios[1] / box.ratios[0]) < 1);
  assert.strictEqual(chart.at(box, R, first.kmh + 1).gear, 2);
});
