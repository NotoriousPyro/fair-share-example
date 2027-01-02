/* node --test — the lawn is built and filled before play, by the low warm
 * views from the road, and only shown once play starts. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const path = require('node:path');
const vm = require('node:vm');
const fs = require('node:fs');

function rig(state, camAt, carAt) {
  const window = { RC: {} }, sandbox = vm.createContext({ window, RC: window.RC });
  sandbox.self = sandbox;
  ['js/vendor/three.min.js', 'js/world/grass.js'].forEach(file =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), sandbox));
  const THREE = sandbox.THREE || window.THREE;
  const RC = window.RC;
  RC.models = { grassCabin: { update() {}, cut() {} } };
  RC.app = { getState: () => state };
  RC.car = { state: { pos: { x: carAt[0], z: carAt[1] } } };
  RC.sceneryQuality = { off: false };
  RC.snowCover = { amount: () => 0 };
  RC.textures = { grass: () => ({}) };
  RC.core = { weak: false };
  const W = { root: new THREE.Group(), lawnSurvey: () => ({}), lawnTint: '' };
  const grass = RC.worldParts.grass(W);
  const scene = new THREE.Group();
  const camera = {
    position: new THREE.Vector3(camAt[0], camAt[1], camAt[2]),
    getWorldDirection: v => v.set(0, 0, -1)
  };
  return { RC, W, grass, scene, camera, blades: () => W.root.getObjectByName('lawn-blades') };
}

test('a low warm view from the road prepares the lawn, hidden, before play', () => {
  const g = rig('menu', [10, 2.5, 10], [10, 10]);
  g.grass.update(g.scene, g.camera);
  const blades = g.blades();
  assert.ok(blades, 'the menu warm view from the road builds the lawn');
  assert.strictEqual(blades.visible, false, 'but does not show it outside play');
  assert.ok(blades.count > 0, 'and fills it, so the first play frame finds it ready');
});

test('the high menu orbit and a far camera build nothing', () => {
  const high = rig('menu', [10, 20, 10], [10, 10]);
  high.grass.update(high.scene, high.camera);
  assert.ok(!high.blades(), 'the orbit camera high above builds no lawn');
  const far = rig('menu', [500, 2.5, 500], [10, 10]);
  far.grass.update(far.scene, far.camera);
  assert.ok(!far.blades(), 'a low camera far from the own car builds none');
});

test('play shows the prepared lawn, and only from a low camera', () => {
  const g = rig('menu', [10, 2.5, 10], [10, 10]);
  g.grass.update(g.scene, g.camera);
  const blades = g.blades();
  assert.ok(blades && !blades.visible);
  g.RC.app.getState = () => 'play';
  g.grass.update(g.scene, g.camera);
  assert.strictEqual(blades.visible, true, 'play shows the lawn already built');
  assert.ok(blades.count > 0);
  g.camera.position.y = 20;
  g.grass.update(g.scene, g.camera);
  assert.strictEqual(blades.visible, false, 'from high above the blades stay hidden');
});
