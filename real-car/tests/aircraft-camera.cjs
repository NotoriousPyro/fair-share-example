/* A walker keeps his camera behind him: it goes round an aircraft that
   stands in the way and does not press down onto his head. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
global.innerWidth = 1280;
global.innerHeight = 720;
global.addEventListener = () => {};
global.THREE = require('../js/vendor/three.min.js');
global.RC = {
  core: { scene: new THREE.Scene(), onResize() {} },
  player: { state: { mode: 'foot' } },
  armyBunker: { inside: () => false }
};
require('../js/data/tuning.js');
require('../js/models/aircraft-hulls.js');
require('../js/camera.js');

const heli = new THREE.Group();
heli.name = 'helicopter';
RC.core.scene.add(heli);
RC.aircraftHulls.register(heli);
RC.camera.init();

const pos = new THREE.Vector3(2.2, 0, 0);
const walker = { pos, heading: -Math.PI / 2, speed: 0 };     /* the hull is behind him */
RC.player.state.pos = pos;
RC.camera.snap(walker);
for (let i = 0; i < 180; i++) RC.camera.update(1 / 60, walker);
const eye = RC.camera.camera.position;
const level = Math.hypot(eye.x - pos.x, eye.z - pos.z);
assert.ok(level > 2.4, 'as far behind as usual: ' + level.toFixed(1));
const from = new THREE.Vector3(pos.x, 1.22, pos.z);
assert.ok(RC.aircraftHulls.cameraFraction(from, eye) > 0.9, 'nothing of the aircraft between');
console.log('Aircraft camera: goes round the hull and keeps its distance.');
