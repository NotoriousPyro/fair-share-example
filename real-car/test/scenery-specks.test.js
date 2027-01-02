'use strict';
/* What is too small to be seen is not drawn, and is back right after
 * (js/scenery-quality.js). */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

test('parts under about two pixels are left out of the picture, lamps are not', () => {
  const context = { THREE, RC: { core: {} } };
  context.window = context;
  let quality;
  context.RC.graphicsQuality = { onChange: fn => { quality = fn; } };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/scenery-quality.js'), 'utf8'), context);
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

  far.visible = false;        /* the game puts it away between two looks */
  RC.sceneryQuality.before(camera);
  RC.sceneryQuality.after();
  assert.strictEqual(far.visible, false, 'not brought back by what was found before');
  far.visible = true;
  camera.position.z = -590;
  RC.sceneryQuality.before(camera);
  assert.strictEqual(far.visible, true, 'looked for anew once the camera has moved');
  RC.sceneryQuality.after();
  camera.position.z = 0;

  /* brought close while the camera stands still: found again within a few frames */
  RC.sceneryQuality.before(camera);
  RC.sceneryQuality.after();
  far.position.z = -20;
  far.updateMatrixWorld();
  let frames = 0, shown = false;
  while (!shown && frames < 10) {
    frames++;
    RC.sceneryQuality.before(camera);
    shown = far.visible;
    RC.sceneryQuality.after();
  }
  assert.ok(shown, 'looked for anew after some frames');
  far.position.z = -600;
  far.updateMatrixWorld();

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
