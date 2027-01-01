/* node --test real-car/test/ — the warhead's wave keeps the time its damage
 * keeps, and a new game leaves no flash or cloud behind. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function load() {
  const window = { RC: {
    car: { groundHeight: () => 0, state: { pos: { x: 500, z: 0 } } },
    core: { scene: new THREE.Scene(), renderer: { toneMappingExposure: 1.15 } },
    audio: { heard: [], roar(d) { this.heard.push(d); } }
  } };
  const document = { createElement: () => ({ style: {} }), body: { appendChild() {} } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/warhead-effects.js', 'utf8'),
    { window, RC: window.RC, THREE, document });
  return window.RC;
}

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
