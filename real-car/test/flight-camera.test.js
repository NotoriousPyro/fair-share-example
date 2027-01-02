/* node --test real-car/test/ — the pilot can drag to look round, the view
 * comes back, and out of the aircraft the camera is level again. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('a drag looks round and eases back; leaving levels the camera', () => {
  const heard = {};
  const RC = { core: { onResize() {} }, player: { state: { mode: 'foot' } }, flight: { active: () => true } };
  const window = { RC, innerWidth: 1280, innerHeight: 720, addEventListener: (t, f) => { heard[t] = f; } };
  const canvas = { style: {}, addEventListener: (t, f) => { heard['canvas ' + t] = f; } };
  RC.core.renderer = { domElement: canvas };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/camera.js', 'utf8'), { window, RC, THREE, performance,
    document: { addEventListener() {}, pointerLockElement: null } });
  RC.camera.init();
  heard['canvas pointerdown']({ pointerId: 1, clientX: 0, clientY: 0 });
  heard.pointermove({ pointerId: 1, clientX: 100, clientY: -50 });
  const dragged = RC.camera.flightLook(0.1);
  assert.ok(dragged.yaw > 0.5 && dragged.pitch > 0.1, 'held where dragged: ' + JSON.stringify(dragged));
  heard.pointerup({ pointerId: 1 });
  for (let i = 0; i < 60; i++) RC.camera.flightLook(1 / 30);
  assert.deepStrictEqual({ ...RC.camera.flightLook(0) }, { yaw: 0, pitch: 0 });

  const cam = RC.camera.camera;
  cam.up.set(0, -1, 0);                 /* on its back, in the cockpit */
  cam.lookAt(0, 0, -10);
  RC.camera.leaveAircraft();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
  assert.ok(up.y > 0.99, 'level: ' + up.y);
});
