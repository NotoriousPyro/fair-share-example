const assert = require('node:assert/strict');
global.window = global;
global.THREE = require('../js/vendor/three.min.js');
require('../js/models/aircraft-hulls.js');

const scene = new THREE.Scene();
const plane = new THREE.Group();
plane.name = 'propPlane';
scene.add(plane);
const hulls = RC.aircraftHulls;
hulls.register(plane);
const focus = new THREE.Vector3(-4, 1.22, -0.62);
const high = new THREE.Vector3(-8.5, 3.8, -0.62);
const low = new THREE.Vector3(-8.5, 1.77, -0.62);
let contacts = 0;
hulls.walk(focus, 0, (x, z, cos, sin, hx, hz) => {
  if (Math.abs(focus.x - x) < hx && Math.abs(focus.z - z) < hz) contacts++;
});
assert.equal(contacts, 0);
assert.ok(hulls.cameraFraction(focus, high) < 1);
assert.equal(hulls.cameraFraction(focus, low), 1);
plane.position.set(10, 2, 7);
plane.rotation.y = Math.PI / 2;
const toWorld = (point) => plane.localToWorld(point.clone());
assert.ok(hulls.cameraFraction(toWorld(focus), toWorld(high)) < 1);
assert.equal(hulls.cameraFraction(toWorld(focus), toWorld(low)), 1);
scene.remove(plane);
assert.equal(hulls.cameraFraction(toWorld(focus), toWorld(high)), 1);
console.log('Aircraft hull camera clipping follows the parked pose and preserves clearance below the wing.');
