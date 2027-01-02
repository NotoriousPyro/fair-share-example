/* node --test real-car/test/ — the warhead's smoke keeps to what one view may
 * cost, and a lower setting thins a cloud already there. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function town() {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
  let change;
  const RC = {
    car: { groundHeight: () => 0, state: { pos: { x: 40, z: 0 } } },
    core: { scene: new THREE.Scene(), renderer: { toneMappingExposure: 1 } },
    camera: { camera },
    graphicsQuality: { onChange(fn) { change = fn; } }
  };
  const document = { createElement: () => ({ style: {} }), body: { appendChild() {} } };
  const context = { window: { RC }, RC, THREE, document };
  vm.createContext(context);
  ['smoke-budget.js', 'effects-quality.js', 'smoke-lighting.js', 'warhead-effects.js'].forEach(f =>
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), context));
  const smoke = () => RC.core.scene.children.find(o => o.name === 'warhead-cloud').geometry.instanceCount;
  camera.position.set(60, 2, 0);
  camera.lookAt(0, 30, 0);
  RC.warheadEffects.start({ x: 0, z: 0 });
  for (let i = 0; i < 100; i++) RC.warheadEffects.update(0.1);
  return { RC, camera, smoke, set: particles => change({ particles, spill: 'high' }) };
}

test('a lower setting thins the standing cloud at once, and Off takes the smoke away', () => {
  const t = town(), high = t.smoke();
  assert.ok(high > 100);
  t.set('low');
  const low = t.smoke();
  assert.ok(low > 0 && low < high / 2, low + ' of ' + high);
  t.set('off');
  assert.strictEqual(t.smoke(), 0);
  t.set('high');
  assert.strictEqual(t.smoke(), high);
});

test('smoke behind the view costs nothing, and what is seen keeps to its limit', () => {
  const t = town();
  t.camera.lookAt(120, 2, 0);
  t.RC.warheadEffects.update(0.01);
  const away = t.smoke();
  t.camera.lookAt(0, 30, 0);
  t.RC.warheadEffects.update(0.01);
  assert.ok(away < t.smoke() / 3, away + ' of ' + t.smoke());
  const view = t.RC.smokeBudget.allot(1, 1, t.camera);
  let drawn = 0;
  for (let i = 0; i < 100; i++) drawn += view.take(30, 16, 0, 30);
  assert.ok(view.used <= t.RC.smokeBudget.LIMITS[1].screens + 1e-9 && drawn < 20);
});

test('over the limit, the newest smoke is the smoke that shows', () => {
  const t = town();
  const view = t.RC.smokeBudget.allot(2, 200 / 520 / 100, t.camera);
  const fits = view.newest([1, 2, 3, 4], () => [0, 30, 0, 1]);
  assert.strictEqual(fits.join(), '0,0,1,1');
});

test('Ultra lights the cloud deeper, and any lower setting drops that by the next frame', () => {
  const t = town(), cloud = t.RC.core.scene.children.find(o => o.name === 'warhead-cloud');
  const drawn = () => {
    cloud.onBeforeRender(null, null, t.camera);
    return cloud.material.uniforms.depth.value;
  };
  t.RC.graphicsQuality.settings = { mode: 'ultra' };
  assert.strictEqual(drawn(), 2);
  t.RC.graphicsQuality.settings = { mode: 'manual' };
  assert.strictEqual(drawn(), 1);
  t.set('low');
  assert.strictEqual(drawn(), 0);
});
