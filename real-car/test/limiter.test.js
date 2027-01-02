/* node --test real-car/test/ — the rev limiter holds the driven wheels, so
 * pushing against a wall stores no speed that launches the car afterwards. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town() {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {} };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/transmissions', 'data/inputMap',
    'vehicle-handling', 'transmission', 'tyre-forces', 'models/wheel-damage', 'body-attitude',
    'vehicle-impact', 'vehicle-roll', 'car']
    .forEach(name => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  game.RC.core = { scene: new game.THREE.Scene(), input: { keys: {} } };
  game.RC.data.physicsTuning.grip.asphaltDry = 0.5;   /* a wet road: the wheels spin */
  game.RC.car.init(game.RC.core.scene);
  return game.RC.car;
}

/* throttle held for some seconds with something in the way */
function push(car, seconds) {
  const at = car.state.pos.clone();
  for (let t = 0; t < seconds * 60; t++) {
    car.update(1 / 60, { throttle: 1, steer: 0, brake: 0 });
    car.state.pos.copy(at);
    car.state.speed = 0;
  }
}

for (const [after, brake] of [['letting go', 0], ['braking', 1]]) {
  test('no surge on ' + after + ' after a long push against a wall', () => {
    const car = town();
    push(car, 8);
    car.state.speed = 0.5;    /* the wall lets it roll */
    let fastest = 0;
    for (let t = 0; t < 180; t++) {
      car.update(1 / 60, { throttle: 0, steer: 0, brake });
      fastest = Math.max(fastest, car.state.speed);
    }
    assert.ok(fastest < 1.5, 'reached ' + fastest.toFixed(1) + ' m/s');
  });
}
