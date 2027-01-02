'use strict';
/* What is too small to be seen is not drawn, and is back right after
 * (js/scenery-quality.js). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('parts under about two pixels are left out of the picture, lamps are not', () => {
  const context = { THREE, RC: { core: {} } };
  context.window = context;
  let quality;
  context.RC.graphicsQuality = { onChange: fn => { quality = fn; } };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/scenery-quality.js'), 'utf8'), context);
  const RC = context.RC;
  const scene = RC.core.scene = new THREE.Scene();
  function part(size, z, material = new THREE.MeshStandardMaterial()) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), material);
    mesh.position.z = z;
    scene.add(mesh);
    return mesh;
  }
  const near = part(0.5, -20), far = part(0.5, -600), house = part(10, -600);
  const lamp = part(0.5, -600, new THREE.MeshBasicMaterial());
  scene.updateMatrixWorld();
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 2000);
  const drawn = () => [near, far, house, lamp].map(m => m.visible);

  RC.sceneryQuality.before(camera);
  assert.deepStrictEqual(drawn(), [true, false, true, true]);
  RC.sceneryQuality.after();
  assert.deepStrictEqual(drawn(), [true, true, true, true]);

  let looks = 0;
  const visit = scene.traverseVisible;
  scene.traverseVisible = function (fn) { looks++; return visit.call(this, fn); };
  for (let i = 0; i < 4; i++) {
    RC.sceneryQuality.before(camera);
    assert.deepStrictEqual(drawn(), [true, false, true, true], 'still left out a frame later');
    RC.sceneryQuality.after();
  }
  assert.strictEqual(looks, 0, 'without going through the town again');
  camera.position.z = -590;
  RC.sceneryQuality.before(camera);
  assert.strictEqual(far.visible, true, 'seen at once after a jump');
  RC.sceneryQuality.after();
  camera.position.z = 0;

  camera.zoom = 8;
  camera.updateProjectionMatrix();
  RC.sceneryQuality.before(camera);
  assert.strictEqual(far.visible, true, 'seen through a scope');
  RC.sceneryQuality.after();

  camera.zoom = 1;
  camera.updateProjectionMatrix();
  quality({ longRange: true, scenery: 'high', distance: 'high' });
  RC.sceneryQuality.before(camera);
  assert.strictEqual(far.visible, true, 'Ultra draws everything');
  RC.sceneryQuality.after();
});
