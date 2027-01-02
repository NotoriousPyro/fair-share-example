/* node --test real-car/test/traction-control.test.js — traction control: a
 * fully tuned car pulls away on grass, its driven wheels spinning only a
 * little, and takes the road again without a leap in the engine's revs. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const FULL = { ecu: 'ecu-race', turbo: 'turbo-conversion', stage: 'turbo-stage-3',
  intercooler: 'intercooler-race', tyres: 'tyres-race', suspension: 'suspension-race' };
const SOAKED = { wetness: 1, snow: 0 };

/* a highway along z, 8 m wide, with grass beyond its shoulder */
function town(parts, weather) {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {} };
  game.window = game.self = game;
  vm.createContext(game);
  const wheels = {};
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/transmissions', 'data/inputMap',
    'vehicle-handling', 'transmission', 'tyre-forces', 'models/wheel-damage', 'body-attitude',
    'vehicle-impact', 'vehicle-roll', 'road-grip', 'tuning-engine', 'tuning-chassis', 'car']
    .forEach(name => {
      loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game);
      if (name !== 'tyre-forces') return;
      const create = game.RC.tyreForces.create;
      game.RC.tyreForces.create = () => {
        const tyres = create(), step = tyres.step;
        tyres.step = (dt, input) => {
          const out = step(dt, input);
          wheels.spin = out.driven.omega * input.radiusM - out.speed;
          return out;
        };
        return tyres;
      };
    });
  const RC = game.RC;
  RC.core = { scene: new game.THREE.Scene(), input: { keys: {} } };
  RC.world = { nearestRoad: at => ({ dist: Math.abs(at.x), class: 'highway' }), halfWidth: 4 };
  RC.tuningParts = { current: () => 'own', fitted: () => parts, settings: () => [], gearing: () => null };
  RC.tuningEngine.use(parts);
  RC.weather = { state: weather };
  if (parts.ecu) RC.data.tuning.car.accelCurve.forEach(knot => { knot[1] *= 1.61; });
  RC.car.init(RC.core.scene);
  return { car: RC.car, wheels };
}

/* full throttle for some seconds, from rest at x heading for the road */
function launch(parts, x, seconds, each) {
  const { car, wheels } = town(parts);
  car.reset({ x, y: 0, z: 0 }, Math.PI / 2);
  for (let i = 0; i < seconds * 60; i++) {
    car.update(1 / 60, { throttle: 1, steer: 0, brake: 0 });
    if (each) each(car.state, wheels.spin);
  }
  return car.state;
}

for (const [name, parts, least] of [['stock', {}, 5], ['fully tuned', FULL, 4.3]]) {
  test('a ' + name + ' car pulls away on grass without spinning its wheels up', () => {
    let most = 0;
    const state = launch(parts, 100, 3, (s, spin) => { most = Math.max(most, spin); });
    assert.strictEqual(state.grassFraction, 1);
    assert.ok(state.speed > least, 'reached ' + state.speed.toFixed(2) + ' m/s');
    assert.ok(most > 0.2 && most < 2, 'wheels ran ' + most.toFixed(2) + ' m/s ahead');
  });
}

test('back on the road the revs climb on without a flare', () => {
  let rpm = 0, jump = 0, onGrass = 1;
  launch(FULL, 12, 4, (s, spin) => {
    if (s.gear === 1 && rpm) jump = Math.max(jump, s.rpm - rpm);
    rpm = s.rpm;
    onGrass = s.grassFraction;
    assert.ok(spin < 2, 'wheels ran ' + spin.toFixed(2) + ' m/s ahead');
  });
  assert.strictEqual(onGrass, 0, 'it reached the asphalt');
  assert.ok(jump < 100, 'the revs jumped ' + jump.toFixed(0) + ' rpm in one frame');
});

/* metres in the first two seconds, on soaked grass, after braking to rest */
function restart(parts) {
  const { car } = town(parts, SOAKED);
  car.reset({ x: 100, y: 0, z: 0 }, Math.PI / 2);
  const hold = (input, seconds) => {
    for (let i = 0; i < seconds * 30; i++) car.update(1 / 30, input);
  };
  hold({ throttle: 1 }, 1);
  for (let i = 0; i < 90 && car.state.speed > 0.02; i++) car.update(1 / 30, { brake: 1 });
  hold({}, 0.5);
  const from = car.state.pos.clone();
  hold({ throttle: 1, steer: 1 }, 2);
  return car.state.pos.distanceTo(from);
}

test('race tyres give up little more on soaked grass than on dry', () => {
  const stock = restart({}), full = restart(FULL);
  assert.ok(full > 0.65 * stock, full.toFixed(2) + ' m against ' + stock.toFixed(2) + ' m');
});
