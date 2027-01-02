/* node --test real-car/test/ — on grass the fitted car still steers, and a
 * verge is felt tyre by tyre. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const FULL = { ecu: 'ecu-race', turbo: 'turbo-conversion', stage: 'turbo-stage-3',
  intercooler: 'intercooler-race', tyres: 'tyres-race', suspension: 'suspension-race' };
const ENGINE = 1.61;   /* what the garage's race parts add to the pull curve */

/* a highway along z, 8 m wide, with grass beyond its gravel shoulder */
function car(parts) {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {} };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/transmissions', 'data/inputMap',
    'vehicle-handling', 'transmission', 'tyre-forces', 'models/wheel-damage', 'body-attitude',
    'vehicle-impact', 'vehicle-roll', 'tuning-engine', 'tuning-chassis', 'car']
    .forEach(name => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  const RC = game.RC;
  RC.core = { scene: new game.THREE.Scene(), input: { keys: {} } };
  RC.world = { nearestRoad: at => ({ dist: Math.abs(at.x), class: 'highway' }), halfWidth: 4 };
  RC.tuningParts = { current: () => 'own', fitted: () => parts, settings: () => [] };
  RC.tuningEngine.use(parts);
  if (parts.ecu) RC.data.tuning.car.accelCurve.forEach(knot => { knot[1] *= ENGINE; });
  RC.car.init(RC.core.scene);
  return RC.car;
}

/* full lock and full throttle from 30 km/h out in the field: rad turned */
function bend(parts) {
  const driven = car(parts);
  driven.reset({ x: 100, y: 0, z: 0 }, 0);
  driven.state.speed = 8.3;
  for (let i = 0; i < 120; i++) driven.update(1 / 60, { throttle: 1, steer: 1, brake: 0 });
  assert.strictEqual(driven.state.grassFraction, 1);
  return Math.abs(driven.state.heading);
}

test('a fully tuned car turns on grass nearly as well as a stock one', () => {
  const stock = bend({}), tuned = bend(FULL);
  assert.ok(tuned > 0.8 * stock, 'turned ' + tuned.toFixed(2) + ' against ' + stock.toFixed(2));
});

test('over a verge the share on grass follows the tyres, and starts afresh', () => {
  const driven = car({});
  const at = x => {
    driven.reset({ x, y: 0, z: 0 }, 0);
    driven.update(1 / 60, { throttle: 0, steer: 0, brake: 0 });
    return [driven.state.grassFraction, driven.state.surface];
  };
  assert.deepStrictEqual(at(0), [0, 'asphalt']);
  assert.deepStrictEqual(at(4.6), [0.5, 'gravel']);
  assert.deepStrictEqual(at(8), [1, 'grass']);
  driven.reset({ x: 0, y: 0, z: 0 }, 0);
  assert.strictEqual(driven.state.grassFraction, 0);
});
