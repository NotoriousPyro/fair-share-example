/* node --test real-car/test/*.test.js — the workshop's comparison shows what a
 * part gains and loses, and only what its system can change. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = {};
context.window = context;
vm.createContext(context);
['data/tuning.js', 'data/physicsTuning.js', 'vehicle-handling.js', 'data/transmissions.js', 'transmission.js', 'tuning-parts.js',
  'tuning-engine.js', 'tuning-chassis.js', 'workshop-graphs.js', 'tuning-menu.js'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
const RC = context.RC;
const base = { maxSpeed: RC.data.tuning.car.maxSpeed, knots: RC.data.tuning.car.accelCurve };
const car = parts => RC.tuningMenu.figures({ id: 'own' }, base, parts, {});

test('race cams lose pull low down and gain it high up, and both are said', () => {
  const r = RC.workshopGraphs.ranges(car({}), car({ cams: 'cams-race' }));
  assert.ok(r.loss.length && r.gain.length);
  assert.ok(r.loss[0][0] < r.gain[0][0]);
  const power = RC.workshopGraphs.rows('Engine', 'cams', car({}), car({ cams: 'cams-race' }))[0];
  assert.ok(power.unit === 'kW' && power.change === power.to - power.from && power.better === 1);
});

test('tyres are compared by grip, not by engine figures; less roll is better', () => {
  const rows = (slot, part) => RC.workshopGraphs.rows('Chassis', slot, car({}), car({ [slot]: part }));
  const tyres = rows('tyres', 'tyres-race');
  assert.deepStrictEqual(Array.from(tyres, r => r.name), ['Road grip', 'Grass grip', 'Turn-in']);
  assert.deepStrictEqual([tyres[0].better, tyres[1].better], [1, -1]);
  const roll = rows('suspension', 'suspension-sports').find(r => r.name === 'Body roll');
  assert.ok(roll.change < 0 && roll.better === 1);
});
