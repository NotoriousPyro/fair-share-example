/* node --test real-car/test/*.test.js — noon is exposed lower than dusk and
 * night, and the game starts with the noon light. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');

test('the hour sets the exposure, and leaves a passing flash alone', () => {
  const color = () => ({ setStyle() {} });
  const sun = { color: color(), position: { set() {} } };
  const context = { document: { getElementById: () => null } };
  context.window = context;
  vm.createContext(context);
  context.RC = { core: { renderer: { toneMappingExposure: 0 }, sun, scene: { traverse() {} } } };
  loadScript.run(read('data/atmosphere.js') + read('daycycle.js'), context);
  const RC = context.RC, renderer = RC.core.renderer, noon = RC.data.atmosphere.exposure;
  RC.daycycle.update(0.01);
  assert.strictEqual(renderer.toneMappingExposure, noon);
  renderer.toneMappingExposure = 3;
  RC.daycycle.update(0.01);
  assert.strictEqual(renderer.toneMappingExposure, 3);
  RC.daycycle.setTime(180);                      /* night */
  RC.daycycle.update(0.01);
  assert.ok(renderer.toneMappingExposure > noon);
});

test('the game starts in the light of noon', () => {
  const context = {};
  context.window = context;
  vm.createContext(context);
  loadScript.run(read('data/atmosphere.js'), context);
  const a = context.RC.data.atmosphere, core = read('core.js');
  assert.ok(core.includes(`toneMappingExposure = ${a.exposure};`));
  assert.ok(core.includes(`DirectionalLight(${a.sun.color.replace('#', '0x')}, ${a.sun.intensity.toFixed(1)})`));
  assert.ok(core.includes(`HemisphereLight(${a.ambient.color.replace('#', '0x')}, ` +
    `${a.ambient.groundColor.replace('#', '0x')}, ${a.ambient.intensity})`));
});
