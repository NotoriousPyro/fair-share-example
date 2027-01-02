'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the player's car, told to drive as one kind of vehicle */
function town(kind) {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {} };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/inputMap', 'vehicle-handling', 'data/transmissions', 'transmission',
    'tyre-forces', 'models/wheel-damage', 'body-attitude', 'vehicle-impact', 'vehicle-roll', 'car']
    .forEach(name => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  const own = game.RC.vehicleHandling.PROFILES[kind];
  game.RC.vehicleHandling.of = () => own;
  game.RC.core = { scene: new game.THREE.Scene(), input: { keys: {} } };
  game.RC.car.init(game.RC.core.scene);
  return game.RC.car;
}

function run(car, seconds, throttle, steer) {
  for (let t = 0; t < seconds * 60; t++) car.update(1 / 60, { throttle, steer, brake: 0 });
}

/* 0 to 50 km/h, top speed, and how far round a junction and a bend it comes */
function drive(kind) {
  let car = town(kind), seconds = 0;
  while (car.state.speed < 13.9 && seconds < 20) { run(car, 0.1, 1, 0); seconds += 0.1; }
  run(car, 60, 1, 0);
  const top = car.state.speed * 3.6;
  const turn = (speed, time) => {
    car = town(kind);
    car.state.speed = speed;
    run(car, time, 1, 1);
    return Math.abs(car.state.heading);
  };
  return { seconds, top, junction: turn(8, 1.5), bend: turn(22, 2) };
}

test('a compact, a sedan, a sports car and a van drive differently', () => {
  const [compact, sedan, sports, van] = ['compact', 'sedan', 'sports', 'van'].map(drive);
  assert.ok(sports.seconds < sedan.seconds && sedan.seconds < van.seconds, 'getting away');
  assert.ok(sports.top > sedan.top && sedan.top > van.top, 'top speed');
  assert.ok(sports.junction > sedan.junction && sedan.junction > van.junction, 'the junction');
  assert.ok(compact.junction > sedan.junction, 'a compact is nimble in town');
  assert.ok(sports.bend > sedan.bend && sedan.bend > van.bend, 'the bend');
});

test('the models say what they are', () => {
  const game = { window: {} };
  game.window = game;
  vm.createContext(game);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/vehicle-handling.js'), 'utf8'), game);
  const { of, PROFILES } = game.RC.vehicleHandling;
  assert.strictEqual(of({ name: 'van', userData: {} }), PROFILES.van);
  assert.strictEqual(of({ name: 'traffic-sedan', userData: { handling: 'sports' } }), PROFILES.sports);
  assert.strictEqual(of(null), PROFILES.sedan);
});
