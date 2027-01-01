/* node --test real-car/test/ — who sits in a car is seen through its glass. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

test('a shared car gets see-through glass, and its own again when emptied', () => {
  const RC = {};
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/lan/glass.js', 'utf8'), { window: { RC }, RC });
  const material = () => ({ map: {}, userData: {}, emissiveIntensity: 0, clone: () => material() });
  const skin = name => ({ isMesh: true, name, material: material() });
  const parts = [skin('body'), skin('doorLeft-body'), skin('body-paint')];
  const own = parts.map(p => p.material);
  const car = { traverse: fn => parts.forEach(fn) };

  RC.lanGlass.update([car]);
  assert.deepStrictEqual(parts.map(p => !!p.material.transparent), [true, true, false]);
  const shader = { fragmentShader: 'float glass = 1.0;\n#include <output_fragment>' };
  parts[0].material.onBeforeCompile(shader);
  assert.match(shader.fragmentShader, /gl_FragColor\.a \*= mix\(1\.0, 0\.45, glass\)/);

  const charred = material();
  parts[1].material = charred;                      /* burnt meanwhile */
  RC.lanGlass.update([]);
  assert.strictEqual(parts[0].material, own[0]);
  assert.strictEqual(parts[1].material, charred);
});
