/* Which engine each vehicle has, and that its dimensions and timing make sense. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const window = { RC: {} };
const game = vm.createContext({ window, RC: window.RC });
const read = file => loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), game);
read('js/vehicle-handling.js');
read('js/sounds/engine-geometry.js');
read('js/sounds/engine-families.js');
const geometry = window.RC.engineGeometry;
const families = window.RC.engineFamilies;

test('each kind of vehicle has its own engine', () => {
  const of = (name, handling, parts) => families.of({ name, userData: { handling } }, parts);
  assert.strictEqual(of('sedan'), 'everyday');
  assert.strictEqual(of('hatch', 'compact'), 'light');
  assert.strictEqual(of('coupe', 'sports'), 'muscle');
  assert.strictEqual(of('police-cruiser'), 'police');
  assert.strictEqual(of('van'), 'van');
  assert.strictEqual(of('ambulance'), 'ambulance');
  assert.strictEqual(of('fire-truck'), 'pumper');
  assert.strictEqual(of('motorbike'), 'bike');
  /* fitted parts never swap the engine: they show in the revs and the load */
  assert.strictEqual(of('sedan', '', { cams: 'cams-race' }), 'everyday');
  assert.strictEqual(of('coupe', 'sports', { turbo: 'turbo-conversion', stage: 'turbo-stage-3' }), 'muscle');
});

test('the cylinders add up to the engine each one is', () => {
  const litres = { everyday: 2, light: 1.4, muscle: 5.7, police: 3.7, van: 2.2,
    ambulance: 6.7, pumper: 8.9, bike: 0.7 };
  assert.deepStrictEqual(Object.keys(families.FAMILIES), Object.keys(litres));
  for (const name in litres) {
    const motor = families.FAMILIES[name].motor;
    assert.ok(Math.abs(geometry.displacement(motor) - litres[name]) < 0.07,
      name + ' ' + geometry.displacement(motor).toFixed(2));
    assert.strictEqual(motor.runner.length, 1 + Math.max(...motor.bank), name);
  }
  const ring = name => geometry.ring(families.FAMILIES[name].motor);
  assert.ok(ring('pumper') < ring('everyday') && ring('everyday') < ring('bike'), 'big blocks ring low');
});

test('a diesel\'s pressure rises more sharply than a petrol engine\'s', () => {
  const sharpest = name => Math.max(...geometry.tables(families.FAMILIES[name].motor).rise);
  for (const diesel of ['van', 'ambulance', 'pumper']) {
    assert.ok(sharpest(diesel) > 1.2 * sharpest('everyday'), diesel);
  }
});
