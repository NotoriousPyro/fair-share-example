'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('with particles off a house fire still has tall flames and smoke above it', () => {
  const pen = new Proxy({}, { get: (t, k) => k in t ? t[k] :
    () => ({ addColorStop() {} }), set: (t, k, v) => { t[k] = v; return true; } });
  const game = vm.createContext({ document: { createElement: () => ({ getContext: () => pen }) },
    console: { log() {}, warn() {} }, requestAnimationFrame() {} });
  game.window = game;
  loadScript.run(read('js/vendor/three.min.js'), game);
  game.RC = { effectsQuality: { particles: 0, count: () => 0 } };
  loadScript.run(read('js/models/fire.js'), game);
  const scene = new game.THREE.Scene();
  game.RC.fire.init({ scene, camera: new game.THREE.PerspectiveCamera() });
  game.RC.fire.ignite(0, 0, 6);
  game.RC.fire.update(0.1);
  const shown = [];
  scene.traverse(o => { if (o.isMesh && o.visible) shown.push(o); });
  const top = m => m.position.y + m.scale.y / 2;
  const flames = shown.filter(m => m.material.map.image.height === 128);
  const smoke = shown.filter(m => m.material.map.image.height !== 128);
  assert.ok(Math.max(...flames.map(top)) > 3, 'flames taller than a man');
  assert.ok(Math.max(...smoke.map(top)) > 10, 'smoke above the roof');
  for (const axis of ['x', 'z']) {
    const at = flames.map(m => m.position[axis]);
    assert.ok(Math.max(...at) - Math.min(...at) > 2, 'wide seen along ' + axis);
  }
  assert.ok(flames.length + smoke.length <= 12, 'and still cheap');
});
