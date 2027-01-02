/* node --test — a graphics step during play never changes how many lights
 * the town is lit by: that would rebuild its shaders and freeze the game. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('lamps leave or join the scene only outside play', () => {
  let state = 'menu', change;
  const scene = new THREE.Scene();
  const RC = { core: { weak: false }, app: { getState: () => state },
    effectsQuality: { onChange(fn) { change = fn; fn({ spill: 2 }); } } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/emergency-lighting.js', 'utf8'),
    { window: { RC }, RC, THREE });
  RC.emergencyLighting.init(scene);
  const lamps = scene.children.filter(o => o.isSpotLight);
  const lit = () => lamps.filter(lamp => lamp.visible).length;
  assert.strictEqual(lit(), 2);

  state = 'play';
  lamps.forEach(lamp => { lamp.intensity = 5; });
  change({ spill: 0 });
  assert.strictEqual(lit(), 2, 'the light count stays while he drives');
  RC.emergencyLighting.update();
  assert.deepStrictEqual(lamps.map(lamp => lamp.intensity), [0, 0], 'but they are out');

  RC.emergencyLighting.rest();
  assert.strictEqual(lit(), 0, 'at the next pause they cost nothing');

  change({ spill: 2 });
  assert.strictEqual(lit(), 0, 'nor do they come back while he drives');
  state = 'pause';
  change({ spill: 2 });
  assert.strictEqual(lit(), 2, 'chosen in the pause menu, they are back at once');
});

test('everything the game calls on the lamps is there', () => {
  const RC = { core: { weak: false } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/emergency-lighting.js', 'utf8'),
    { window: { RC }, RC, THREE });
  const dir = __dirname + '/../js/';
  const called = new Set(fs.readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.js'))
    .flatMap(f => Array.from(fs.readFileSync(dir + f, 'utf8')
      .matchAll(/RC\.emergencyLighting\.(\w+)/g), m => m[1])));
  assert.ok(called.size > 0);
  called.forEach(name => assert.notStrictEqual(RC.emergencyLighting[name], undefined, name));
});
