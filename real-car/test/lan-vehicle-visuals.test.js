'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load() {
  const lamps = [];
  const RC = { police: { signal: (mesh, phase, on) => lamps.push(on) } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/lan/vehicle-visuals.js'), 'utf8'),
    { window: { RC }, RC });
  return { visuals: RC.lanVehicleVisuals, lamps };
}

const wheel = front => ({ userData: { front, radius: 0.5 },
  rotation: { x: 0, y: 0, order: 'XYZ', reorder(o) { this.order = o; } } });
const cruiser = () => ({ userData: { wheels: [wheel(true), wheel(true), wheel(false), wheel(false)] } });

test('a driver\'s siren, steering and reversing reach the friend\'s copy', () => {
  const { visuals, lamps } = load();
  const mine = cruiser();
  mine.userData.sirenActive = true;
  mine.userData.wheels[0].rotation.y = 0.4;
  const row = new Array(10).fill(0).concat(visuals.fields(mine, true, -5));
  const car = { mesh: cruiser(), row, at: 1000 };
  for (let i = 0; i < 60; i++) visuals.update(car, 2, 1 / 60, 1000);
  const w = car.mesh.userData.wheels;
  assert.ok(Math.abs(w[0].rotation.y - 0.4) < 0.01, 'front wheels steer');
  assert.strictEqual(w[2].rotation.y, 0, 'rear wheels do not');
  assert.ok(Math.abs(w[2].rotation.x - 10) < 0.01, 'rolling backwards, 5 m on a 0.5 m wheel');
  assert.strictEqual(car.mesh.userData.sirenActive, true);
  assert.strictEqual(lamps.at(-1), true);

  visuals.update(car, 2, 1, 5000);                      /* nothing heard for a while */
  assert.ok(Math.abs(w[2].rotation.x - 10) < 0.01);

  row[10] = 0;                                          /* siren off */
  visuals.update(car, 2, 1 / 60, 1000);
  assert.strictEqual(car.mesh.userData.sirenActive, false);
  assert.strictEqual(lamps.at(-1), false);
  assert.deepStrictEqual(Array.from(visuals.fields(mine, false, 3)), [0, 400, 0]);
});
