const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');

test('the satnav turns with the camera, not with him', () => {
  const RC = { camera: { camera: new THREE.PerspectiveCamera() } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/minimap3d.js', 'utf8'),
    { window: { RC }, RC, THREE });
  const cam = RC.camera.camera;
  const look = (x, y, z) => cam.lookAt(x, y, z);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' is not ' + b);

  look(0, 0, -10);
  near(RC.minimap3d.heading(1.5), 0);            /* he faces elsewhere */
  near(RC.minimap3d.heading(-2), 0);             /* he turns, the map does not */
  look(-10, 0, 0);
  near(RC.minimap3d.heading(0), Math.PI / 2);    /* the view turns, the map does */
  look(0, -10, -0.1);
  near(RC.minimap3d.heading(0), Math.PI / 2);    /* straight down: kept */
});
