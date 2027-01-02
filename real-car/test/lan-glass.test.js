/* node --test real-car/test/ — car glass is see-through whether the car is
 * occupied or parked; lanGlass.update no longer swaps anything. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

test('lanGlass.update is a no-op: glass is always on from the material builder', () => {
  const RC = {};
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/lan/glass.js', 'utf8'), { window: { RC }, RC });
  const material = () => ({ map: {}, userData: {}, emissiveIntensity: 0, transparent: true,
    clone: () => material() });
  const skin = name => ({ isMesh: true, name, material: material() });
  const parts = [skin('body'), skin('doorLeft-body'), skin('body-paint')];
  const own = parts.map(p => p.material);
  const car = { traverse: fn => parts.forEach(fn) };

  /* occupied or empty, nothing is swapped: the materials stay as built */
  RC.lanGlass.update([car]);
  assert.deepStrictEqual(parts.map(p => p.material), own);
  RC.lanGlass.update([]);
  assert.deepStrictEqual(parts.map(p => p.material), own);
});

test('vehicleGlass.apply turns a body material see-through on the pane areas', () => {
  const RC = { models: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/models/vehicle-glass.js', 'utf8'),
    { window: { RC }, RC });
  const vg = RC.models.vehicleGlass;
  assert.ok(vg && typeof vg.apply === 'function');

  /* a road-car body material: atlas UV regions */
  const prior = function (shader) { shader.fragmentShader = 'prior;\n' + shader.fragmentShader; };
  const m = {
    userData: {}, transparent: false,
    onBeforeCompile: prior,
    customProgramCacheKey: () => 'road-car'
  };
  vg.apply(m, 'atlas');
  assert.strictEqual(m.transparent, true, 'material turns transparent');
  assert.strictEqual(m.userData.vehicleGlass, true, 'marked as done');
  assert.match(m.customProgramCacheKey(), /^vehicle-glass\|atlas\|road-car$/);

  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <output_fragment>' };
  m.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /\nprior;\n/, 'the prior shader still runs');
  assert.match(shader.fragmentShader, /gl_FragColor\.a \*= mix\(1\.0, outside \? 0\.45 : 0\.10, /);
  assert.match(shader.fragmentShader, /vMapUv\.x >= 0\.328125/, 'atlas pane regions');

  /* applying twice is a no-op */
  const again = m.onBeforeCompile;
  vg.apply(m, 'atlas');
  assert.strictEqual(m.onBeforeCompile, again, 'not wrapped twice');

  /* the packed player sedan: the shader already carries a `glass` factor */
  const p = { userData: {}, transparent: false, onBeforeCompile: null };
  vg.apply(p, 'position');
  const sh2 = { uniforms: {}, vertexShader: '', fragmentShader: 'float glass = 1.0;\n#include <output_fragment>' };
  p.onBeforeCompile(sh2);
  assert.match(sh2.fragmentShader, /gl_FragColor\.a \*= mix\(1\.0, outside \? 0\.45 : 0\.10, glass\)/);
});

function cabin(doorsVisible, cockpit = false, rootVisible = true) {
  const source = fs.readFileSync(__dirname + '/../js/car.js', 'utf8');
  const expression = source.match(/exposedCabin: (function \(\) \{[\s\S]*?\n    \})/)[1];
  const panels = { doorLeft: { pivot: { visible: doorsVisible } },
    doorRight: { pivot: { visible: doorsVisible } } };
  const exterior = { visible: true }, root = { visible: rootVisible };
  const read = vm.runInNewContext('(' + expression + ')', { panels, exterior, root, cockpit });
  return { value: read(), exterior };
}

test('closed glass shows the real driver without a cockpit duplicate', () => {
  const closed = cabin(true);
  assert.strictEqual(closed.value, closed.exterior, 'the occupied cabin is exposed through closed glass');
  const open = cabin(false);
  assert.strictEqual(open.value, open.exterior, 'a missing door still exposes the same seat');
  assert.strictEqual(cabin(true, true).value, null, 'cockpit view keeps only its own driver');
  assert.strictEqual(cabin(true, false, false).value, null, 'a hidden car has no driver');
});
