'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const loadScript = require('./helpers/load-script.js');

function game() {
  const window = {};
  window.window = window;
  const context = vm.createContext(window);
  for (const file of ['data/physicsTuning', 'tyre-forces', 'body-attitude', 'tuning-chassis']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  return window.RC;
}

const RC = game();
const chassis = RC.tuningChassis;

function stopping(tune, grass) {
  const tyres = RC.tyreForces.create(), grip = grass ? tune.grass : tune.grip;
  let speed = 30, metres = 0;
  while (speed > 0.1 && metres < 500) {
    speed = tyres.step(1 / 60, { speed, brake: 1, mu: (grass ? 0.55 : 0.9) * grip, grass,
      brakeScale: grip, stiffness: tune.stiffness }).speed;
    metres += speed / 60;
  }
  return metres;
}

test('stock parts change nothing, and settings need a kit', () => {
  const stock = chassis.forCar(null);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(Object.values(stock))), [1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 1,
    { barShare: 0.5, roll: 1, camber: [0, 0], toe: [0, 0] }, 1, 0]);
  assert.deepStrictEqual(chassis.of({}, { spring: 1.6, frontHeight: -0.06 }), stock);
});

test('better compounds stop shorter on the road, race tyres longer on grass', () => {
  const [stock, road, sports, race] = [undefined, 'tyres-road', 'tyres-sports', 'tyres-race']
    .map(tyres => chassis.of({ tyres }));
  assert.ok(stopping(road) < stopping(stock));
  assert.ok(stopping(sports) < stopping(road));
  assert.ok(stopping(race) < stopping(sports));
  assert.ok(stopping(race, true) > stopping(stock, true));
});

test('a race kit sits lower and rolls less, with its wheels still on the road', () => {
  function corner(tune) {
    const attitude = game().bodyAttitude;
    const state = { heading: 0, speed: 20 }, body = { rotation: { set() {} } };
    const wheel = { x: 0.8, z: -1.3, restY: 0.33, ground: 0.02, node: { position: {} } };
    for (let i = 0; i < 90; i++) {
      state.heading += 0.3 / 60;
      attitude.update(1 / 60, false, state, 0, body, [wheel], 0, 0, 4, 0, 0, tune);
    }
    const p = state.bodyPitch, r = state.bodyRoll;
    const height = wheel.node.position.y * Math.cos(p) * Math.cos(r) +
      Math.cos(p) * Math.sin(r) * wheel.x - Math.sin(p) * wheel.z;
    assert.ok(Math.abs(height - (wheel.restY + wheel.ground)) < 1e-9);
    return Math.abs(r);
  }
  const race = chassis.of({ suspension: 'suspension-race' });
  assert.ok(race.front < -0.04 && race.rear < -0.04);
  assert.ok(corner(race) < corner() * 0.7);
  const soft = chassis.of({ suspension: 'suspension-race' }, { antiRollFront: 0.5, antiRollRear: 0.5, spring: 0.7 });
  assert.ok(corner(soft) > corner(race));
});
