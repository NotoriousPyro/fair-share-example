/* The warhead's dust goes round what stands in its way, and its flash borrows
 * a lamp and gives it back (js/warhead-dust.js, js/warhead-light.js). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function load(files, RC) {
  const window = { RC, listeners: {}, addEventListener(name, fn) { this.listeners[name] = fn; } };
  const context = vm.createContext({ window, RC, THREE });
  for (const f of files) loadScript.run(fs.readFileSync(__dirname + '/../js/' + f + '.js', 'utf8'), context);
  return window;
}

test('the front is thinned and turned aside behind a building, and not beside it', () => {
  const box = new THREE.Box3(new THREE.Vector3(20, 0, -6), new THREE.Vector3(30, 9, 10));
  const window = load(['warhead-dust'], { buildingRegistry: { near: () => [{ box }] } });
  const dust = window.RC.warheadDust;
  dust.start({ x: 0, y: 0, z: 0 });
  const clear = dust.bend(Math.PI, 40, 1, 0);
  assert.deepStrictEqual([Math.round(clear.x), clear.lift, clear.share], [-40, 0, 1]);
  const behind = dust.bend(0, 35, 1, 0);
  assert.ok(behind.share < 0.8 && behind.lift > 2 && behind.z < -1, JSON.stringify(behind));
  assert.strictEqual(dust.bend(0, 15, 1, 0).share, 1, 'before it strikes');

  const body = new THREE.Group();
  window.listeners['rc:structure-removed']({ detail: { body, level: 1, bays: [{ x0: 0, x1: 4, z0: 0, z1: 4 }] } });
  let puffs = 0;
  dust.plumes(1, false, () => puffs++);
  assert.strictEqual(puffs, 3, 'dust where it came down');
});

test('the flash only fades, and its lamp goes back', () => {
  const lamp = new THREE.SpotLight();
  let lent = 0;
  const window = load(['warhead-light'], { emergencyLighting: {
    borrow: () => { lent = 1; return lamp; }, giveBack: () => { lent = 0; } } });
  let last = Infinity;
  for (let t = 0; t < 5.9; t += 0.1) {
    window.RC.warheadLight.update({ x: 0, y: 0, z: 0 }, t);
    assert.ok(lamp.intensity < last, 'brighter again at ' + t);
    last = lamp.intensity;
  }
  window.RC.warheadLight.update({ x: 0, y: 0, z: 0 }, 6);
  assert.deepStrictEqual([lamp.intensity, lent], [0, 0]);
});

test('the roof lamps leave the lent lamp alone, and get their own shape back', () => {
  const lamps = [];
  const window = load(['emergency-lighting'], { core: {} });
  window.RC.emergencyLighting.init({ add: lamp => lamps.push(lamp) });
  const lamp = window.RC.emergencyLighting.borrow(), angle = lamp.angle;
  assert.ok(lamp === lamps[1], 'the second lamp');
  lamp.intensity = 2;
  lamp.angle = 1.5;
  window.RC.emergencyLighting.rest();
  assert.strictEqual(lamp.intensity, 2, 'put out while lent');
  window.RC.emergencyLighting.giveBack();
  window.RC.emergencyLighting.rest();
  assert.deepStrictEqual([lamp.intensity, lamp.angle], [0, angle]);
});
