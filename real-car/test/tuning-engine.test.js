/* node --test real-car/test/*.test.js — fitted engine parts and turbo
 * stages change how the car pulls. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town(parts) {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {} };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/inputMap', 'vehicle-handling', 'data/transmissions', 'transmission',
    'tyre-forces', 'models/wheel-damage', 'body-attitude', 'vehicle-impact', 'vehicle-roll',
    'tuning-engine', 'car']
    .forEach(name => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  game.RC.core = { scene: new game.THREE.Scene(), input: { keys: {} } };
  game.RC.car.init(game.RC.core.scene);
  game.RC.tuningEngine.use(parts);
  return game.RC;
}

function run(RC, seconds, throttle) {
  for (let t = 0; t < seconds * 60; t++) RC.car.update(1 / 60, { throttle, steer: 0, brake: 0 });
}

/* seconds from one speed to another on the same straight road */
function time(parts, from, to) {
  const RC = town(parts);
  let t = 0, start = 0;
  while (RC.car.state.speed < to && t < 60) {
    run(RC, 0.05, 1);
    t += 0.05;
    if (RC.car.state.speed < from) start = t;
  }
  return t - start;
}

const STAGE1 = { turbo: 'turbo-conversion', stage: 'turbo-stage-1' };
const STAGE3 = { turbo: 'turbo-conversion', stage: 'turbo-stage-3',
  intercooler: 'intercooler-race', pistons: 'pistons-sports' };

test('a staged car is quicker than stock, and stock is untouched', () => {
  const RC = town({});
  for (const rpm of [700, 2500, 4500, 6500]) assert.strictEqual(RC.tuningEngine.torque(rpm, 1), 1);
  const stock = time({}, 0, 30), one = time(STAGE1, 0, 30), three = time(STAGE3, 0, 30);
  assert.ok(one < stock * 0.93, `${one} ${stock}`);
  assert.ok(three < one, `${three} ${one}`);
});

test('a bigger stage answers later and pulls harder at the top', () => {
  const engine = town({}).tuningEngine;
  const pull = (parts, rpm, seconds) => {
    engine.use(parts);
    engine.reset();
    let f = 1;
    for (let t = 0; t < seconds * 60; t++) f = engine.step(1 / 60, rpm, 1, 1);
    return f;
  };
  assert.ok(pull(STAGE1, 2500, 0.4) > pull(STAGE3, 2500, 0.4), 'low down, just pressed');
  assert.ok(pull(STAGE3, 4500, 4) > pull(STAGE1, 4500, 4) + 0.15, 'at the top, spooled');
});

test('parts work in different parts of the rev range', () => {
  const engine = town({}).tuningEngine;
  const gain = (id, rpm) => engine.torque(rpm, 0, { x: id }) - 1;
  assert.ok(gain('manifold-sports', 2500) > gain('manifold-sports', 5000));
  assert.ok(gain('cams-race', 2000) < 0 && gain('cams-race', 5000) > 0.1);
});

test('boost builds, drops on lifting and on a shift, and heat is cooled', () => {
  const engine = town({}).tuningEngine, s = engine.state;
  const hold = (seconds, load, gear) => {
    for (let t = 0; t < seconds * 60; t++) engine.step(1 / 60, 4500, load, gear || 1);
  };
  engine.use(STAGE1);
  hold(0.1, 1);
  const early = s.boost;
  hold(3, 1);
  assert.ok(early < 0.5 && s.boost > 0.95 && s.bar > 0.5);
  const shifts = s.shifts;
  engine.step(1 / 60, 3000, 1, 2);
  for (let t = 0; t < 9; t++) engine.step(1 / 60, 3000, 1, 2);
  assert.ok(s.shifts === shifts + 1 && s.shift === 'up' && s.boost < 0.4 && s.valve > 0.95);
  hold(2, 1, 2);
  const releases = s.releases;
  hold(0.5, 0, 2);
  assert.ok(s.releases === releases + 1 && s.boost < 0.05);

  const hot = parts => {
    engine.use(parts);
    engine.reset();
    hold(30, 1);
    return s.heat;
  };
  assert.ok(hot(STAGE1) > 0.8);
  assert.ok(hot(Object.assign({ intercooler: 'intercooler-race' }, STAGE1)) < 0.25);
});

test('the rotor outlasts the pressure, and a short lift recovers sooner than a long one', () => {
  const engine = town({}).tuningEngine, s = engine.state;
  const hold = (seconds, load, rpm) => {
    for (let t = 0; t < seconds * 60; t++) engine.step(1 / 60, rpm || 4500, load, 2);
  };
  const back = lifted => {
    engine.use(STAGE3);
    engine.reset();
    hold(5, 1);
    hold(lifted, 0);
    hold(0.25, 1);
    return s.boost;
  };
  assert.ok(back(0.3) > back(5) + 0.4);

  engine.reset();
  hold(5, 1);
  const held = s.boost, spin = s.rotor;
  hold(3, 1, 6500);
  assert.ok(held > 0.98 && s.boost > 0.98 && s.rotor > spin + 0.08, 'the wastegate holds, the rotor gains');
  hold(0.4, 0);
  assert.ok(s.boost < 0.05 && s.rotor > 0.7);

  hold(5, 1);
  engine.use(Object.assign({}, STAGE3));
  assert.ok(s.rotor > 0.8, 'the same build again keeps spinning');
  engine.use(STAGE1);
  assert.strictEqual(s.rotor + s.boost, 0, 'another build starts at rest');
  engine.use({});
  hold(2, 1);
  assert.strictEqual(s.rotor + s.boost + s.flow, 0);
});
