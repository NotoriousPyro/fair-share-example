/* node --test real-car/test/ — each vehicle's own gearbox: it climbs to its
 * top gear and stays there, and does not hunt. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function town(kind) {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {} };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/transmissions', 'data/inputMap',
    'vehicle-handling', 'transmission', 'tyre-forces', 'models/wheel-damage', 'body-attitude',
    'vehicle-impact', 'vehicle-roll', 'car']
    .forEach(name => vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  const own = game.RC.vehicleHandling.PROFILES[kind];
  game.RC.vehicleHandling.of = () => own;
  game.RC.core = { scene: new game.THREE.Scene(), input: { keys: {} } };
  game.RC.car.init(game.RC.core.scene);
  game.RC.car.fit = box => { game.RC.transmission.of = () => box; };
  return game.RC.car;
}

/* drive for some seconds; the gears it went through, in order */
function run(car, seconds, throttle) {
  const gears = [car.state.gear];
  for (let t = 0; t < seconds * 60; t++) {
    car.update(1 / 60, { throttle: typeof throttle === 'function' ? throttle(t) : throttle, steer: 0, brake: 0 });
    if (car.state.gear !== gears[gears.length - 1]) gears.push(car.state.gear);
  }
  return gears;
}

for (const [kind, count] of [['van', 4], ['sedan', 5], ['sports', 7]]) {
  test(`a ${kind} goes up through ${count} gears, cruises in top and comes back down`, () => {
    const car = town(kind);
    const up = run(car, 60, 1);
    assert.deepStrictEqual(up, Array.from({ length: count }, (_, i) => i + 1), 'one way up');
    assert.ok(car.state.rpm > 3000 && car.state.rpm < 6500, 'rpm ' + car.state.rpm);
    /* holding a speed with taps on the pedal */
    assert.deepStrictEqual(run(car, 20, t => t % 30 < 12 ? 1 : 0), [count], 'no hunting');
    const down = run(car, 120, 0);
    assert.strictEqual(car.state.gear, 1);
    assert.ok(down.every((g, i) => !i || g === down[i - 1] - 1), 'one way down: ' + down);
    assert.strictEqual(car.state.rpm, 700, 'idling');
  });
}

test('the revs belong to the gear and the road speed', () => {
  const car = town('sedan');
  run(car, 8, 1);
  assert.ok(car.state.gear > 1 && car.state.rpm > 700);
  let shifted = false;
  for (let t = 0; t < 1200 && !shifted; t++) {
    const rpm = car.state.rpm, gear = car.state.gear;
    car.update(1 / 60, { throttle: 1, steer: 0, brake: 0 });
    if (car.state.gear > gear) {
      shifted = true;
      assert.ok(car.state.rpm < rpm && car.state.rpm > rpm * 0.85, 'a change takes time');
      run(car, 0.4, 1);
      assert.ok(car.state.rpm < rpm * 0.85, 'then the revs have dropped');
    }
  }
  assert.ok(shifted, 'another change came');
});

const bought = (() => {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/data/transmissions.js'), 'utf8'), { window, RC: window.RC });
  return Object.entries(window.RC.data.gearboxes);
})();
for (const [id, box] of bought) {
  test(`the car itself reaches top gear with ${id}, with road to spare`, () => {
    const car = town(box.kind);
    car.fit(box);
    let into = null;
    for (let t = 0; t < 90 * 60; t++) {
      car.update(1 / 60, { throttle: 1, steer: 0, brake: 0 });
      if (into === null && car.state.gear === box.ratios.length) into = car.state.speed;
    }
    assert.ok(into !== null, 'stayed in gear ' + car.state.gear);
    /* a taller tyre, grass or a slope take a little off the top */
    assert.ok(into < 0.92 * car.state.speed, 'top gear only at ' + (into / car.state.speed).toFixed(2));
  });
}
