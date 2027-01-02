/* node --test real-car/test/ — each vehicle's own gearbox: it climbs to its
 * top gear and stays there, and does not hunt. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town(kind) {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {} };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/transmissions', 'data/inputMap',
    'vehicle-handling', 'transmission', 'firetruck-drive', 'tyre-forces', 'models/wheel-damage', 'body-attitude',
    'vehicle-impact', 'vehicle-roll', 'car']
    .forEach(name => loadScript(game, path.join(__dirname, '../js', name + '.js')));
  const own = game.RC.vehicleHandling.PROFILES[kind];
  game.RC.vehicleHandling.of = () => own;
  game.RC.core = { scene: new game.THREE.Scene(), input: { keys: {} } };
  game.RC.car.init(game.RC.core.scene);
  game.RC.car.THREE = game.THREE;
  game.RC.car.player = player => { game.RC.player = player; };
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

test('the loaded fire engine pulls away on its own diesel and six gears', () => {
  const car = town('firetruck');
  /* its own weight and wheels: what the engine has to move */
  const THREE = car.THREE, mesh = new THREE.Group();
  mesh.name = 'fire-truck';
  mesh.userData = { size: { x: 2.5, y: 3, z: 7 }, wheels: [-2.36, -2.36, 1.72, 1.72].map((z, i) => {
    const wheel = new THREE.Group();
    wheel.position.set(i % 2 ? 0.9 : -0.9, 0.47, z);
    wheel.userData.radius = 0.47;
    mesh.add(wheel);
    return wheel;
  }) };
  car.player({ state: { mode: 'driving', car: { mesh } } });
  let seconds = 0, most = 0;
  const gears = [1];
  while (seconds < 90) {
    car.update(1 / 60, { throttle: 1, steer: 0, brake: 0 });
    seconds += 1 / 60;
    most = Math.max(most, car.state.rpm);
    if (car.state.gear !== gears[gears.length - 1]) gears.push(car.state.gear);
    if (car.state.speed < 50 / 3.6) assert.ok(seconds < 9.5, '50 km/h within 9.5 s');
    else if (seconds < 7) assert.fail('no sports car: 50 km/h after ' + seconds);
  }
  assert.deepStrictEqual(gears, [1, 2, 3, 4, 5, 6], 'one way up');
  assert.ok(most < 2300, 'a diesel\'s revs: ' + most);
  const top = car.state.speed * 3.6;
  assert.ok(top > 85 && top < 110, 'top speed ' + top);
});

const bought = (() => {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/data/transmissions.js'), 'utf8'), { window, RC: window.RC });
  return Object.entries(window.RC.data.gearboxes);
})();
test('the car with a CVT goes as fast as on its gears, in one gear', () => {
  const geared = town('sedan'), varied = town('sedan');
  varied.fit(bought.find(([, box]) => box.cvt)[1]);
  assert.deepStrictEqual(run(varied, 90, 1), [1]);
  run(geared, 90, 1);
  assert.ok(varied.state.cvt, 'the dash knows');
  assert.ok(varied.state.speed > 0.95 * geared.state.speed, varied.state.speed + ' of ' + geared.state.speed);
  assert.ok(varied.state.rpm < 6500, 'rpm ' + varied.state.rpm);
});

for (const [id, box] of bought.filter(([, box]) => !box.cvt)) {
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

test('a tap winds the revs up and down again without a jump', () => {
  const car = town('sedan');
  let last = car.state.rpm, top = 0, most = 0;
  for (let t = 0; t < 90; t++) {
    car.update(1 / 60, { throttle: t < 15 ? 1 : 0, steer: 0, brake: 0 });
    most = Math.max(most, Math.abs(car.state.rpm - last));
    last = car.state.rpm;
    top = Math.max(top, last);
  }
  assert.ok(top > 1500, 'the tap is heard: ' + top);
  assert.ok(most < 100, 'rpm in one frame: ' + most);
  assert.strictEqual(car.state.rpm, 700);
});

test('the wheels spin no faster than the engine has wound up, and stay with it on the brakes', () => {
  const window = { RC: { data: {} } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/transmission.js'), 'utf8'), { window, RC: window.RC });
  const gears = window.RC.transmission, box = { ratios: [4], final: 5, shiftTime: 0.2, upRpm: 5600 };
  const s = gears.create(), drive = { road: 0, wheel: 0, radius: 0.32, throttle: 1 };
  for (let t = 0; t < 30; t++) {
    const most = gears.reach(box, s, 1 / 60, 0.32);
    drive.wheel = most;                          /* nothing holds them */
    gears.step(s, box, 1 / 60, drive);
    assert.ok(Math.abs(gears.speed(box, 1, s.rpm, 0.32) - most) < 1e-9 || s.rpm === 2100, 'engine with wheels');
  }
  assert.ok(s.rpm > 2500 && s.rpm < 3600, 'half a second in: ' + s.rpm);
  /* a hard stop: faster than a free engine falls, and still exact */
  for (let v = drive.wheel; v > 2; v -= 12 / 60) {
    drive.road = drive.wheel = v;
    drive.throttle = 0;
    gears.step(s, box, 1 / 60, drive);
    assert.strictEqual(s.rpm, Math.max(700, gears.rpm(box, 1, v, 0.32)));
  }
});
