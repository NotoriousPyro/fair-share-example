/* node --test real-car/test/ — the warhead's wave keeps the time its damage
 * keeps, and a new game leaves no flash or cloud behind. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function load(daylight) {
  const window = { RC: {
    car: { groundHeight: () => 0, state: { pos: { x: 500, z: 0 } } },
    core: { scene: new THREE.Scene(), renderer: { toneMappingExposure: 1.15 } },
    audio: { heard: [], roar(d) { this.heard.push(d); } }
  } };
  const document = { createElement: () => ({ style: {} }), body: { appendChild() {} }, getElementById: () => null };
  const context = { window, RC: window.RC, THREE, document };
  vm.createContext(context);
  if (daylight) {
    window.RC.core.sun = { color: { setStyle() {} }, position: { set() {} },
      target: { position: { set() {} }, updateMatrixWorld() {} } };
    loadScript.run(fs.readFileSync(__dirname + '/../js/data/atmosphere.js', 'utf8'), context);
    loadScript.run(fs.readFileSync(__dirname + '/../js/daycycle.js', 'utf8'), context);
    window.RC.daycycle.update(0.01);
  }
  loadScript.run(fs.readFileSync(__dirname + '/../js/smoke-lighting.js', 'utf8'), context);
  loadScript.run(fs.readFileSync(__dirname + '/../js/warhead-effects.js', 'utf8'), context);
  return window.RC;
}

test('a long flash follows the hour and restores its current exposure', () => {
  const RC = load(true), fx = RC.warheadEffects;
  const night = RC.data.atmosphere.night.exposure;
  fx.start({ x: 0, z: 0 });
  fx.update(0.05);
  RC.daycycle.setTime(180);
  for (let i = 0; i < 60; i++) {
    RC.daycycle.update(0.05);
    fx.update(0.05);
  }
  assert.ok(Math.abs(RC.core.renderer.toneMappingExposure - night) < 0.02,
    'the old noon exposure does not take over');
  fx.reset();
  assert.strictEqual(RC.core.renderer.toneMappingExposure, night);
});

test('the front is where the blast rings are, when they strike, and runs on', () => {
  const fx = load().warheadEffects;
  [[0, 22], [0.7, 44], [1.6, 70]].forEach(([t, r]) => assert.ok(Math.abs(fx.frontAt(t) - r) < 1e-9));
  for (const d of [30, 60, 200, 400]) assert.ok(Math.abs(fx.frontAt(fx.arrival(d)) - d) < 1e-6, d + ' m');
  assert.strictEqual(fx.arrival(5000), null);
});

test('the roar arrives late, and a new game takes the flash and cloud away', () => {
  const RC = load();
  RC.warheadEffects.start({ x: 0, z: 0 });
  RC.warheadEffects.update(0.05);
  assert.ok(RC.core.renderer.toneMappingExposure > 2, 'the flash');
  assert.strictEqual(RC.audio.heard.length, 0, 'sound is slower than light');
  for (let i = 0; i < 60; i++) RC.warheadEffects.update(0.05);
  assert.strictEqual(RC.audio.heard.length, 1);
  RC.warheadEffects.reset();
  assert.strictEqual(RC.core.renderer.toneMappingExposure, 1.15);
  assert.strictEqual(RC.warheadEffects.state, null);
});

test('the cloud climbs slowly, long after the wave has passed, and still stands', () => {
  const RC = load(), fx = RC.warheadEffects;
  const share = t => (fx.rise(t) - fx.rise(0)) / (fx.rise(1000) - fx.rise(0));
  assert.ok(share(46) < 0.9, 'not up before 46 s');
  assert.ok(share(60) > 0.9);
  fx.start({ x: 0, z: 0 });
  for (let i = 0; i < 900; i++) fx.update(0.1);
  assert.ok(fx.state, 'there after a minute and a half');
});

test('what flies out is flecks, and they come to lie on the ground', () => {
  const RC = load(), fx = RC.warheadEffects;
  fx.start({ x: 0, z: 0 });
  for (let i = 0; i < 120; i++) fx.update(0.1);
  const debris = RC.core.scene.children.find(o => o.name === 'warhead-debris');
  const m = new THREE.Matrix4(), at = new THREE.Vector3(), q = new THREE.Quaternion(), size = new THREE.Vector3();
  assert.ok(debris.count > 20);
  for (let i = 0; i < debris.count; i++) {
    debris.getMatrixAt(i, m);
    m.decompose(at, q, size);
    assert.ok(size.x <= 0.5, 'a piece ' + size.x + ' m long');
    assert.ok(at.y < 0.1, 'in the air at ' + at.y);
  }
});
