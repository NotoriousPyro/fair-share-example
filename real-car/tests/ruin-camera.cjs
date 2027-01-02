/* A car just past a broken house: the view behind it is still inside, and
   stays under the upper floor. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
global.innerWidth = 1280;
global.innerHeight = 720;
global.addEventListener = () => {};
global.THREE = require('../js/vendor/three.min.js');
const FLOOR = 2.98;
let ruin = true;
global.RC = {
  core: { scene: new THREE.Scene(), onResize() {} },
  player: { state: { mode: 'driving' } },
  armyBunker: { inside: () => false },
  /* the house reaches from z 2 to z 12; the car has left it */
  buildingDamage: {
    ceilingAt: (x, z) => ruin && z > 2 && z < 12 ? FLOOR : null,
    sightAt: () => 1
  }
};
require('../js/data/tuning.js');
require('../js/camera.js');
RC.camera.init();

const car = { pos: new THREE.Vector3(0, 0, 0), heading: 0, speed: 0 };
function view() {
  RC.camera.snap(car);
  for (let i = 0; i < 60; i++) RC.camera.update(1 / 60, car);
  return RC.camera.camera.position;
}
const eye = view();
assert.ok(eye.z > 2 && eye.z < 12, 'the camera is in the house: ' + eye.z.toFixed(1));
assert.ok(eye.y < FLOOR - 0.25, 'under the upper floor: ' + eye.y.toFixed(2));
ruin = false;
assert.ok(view().y > FLOOR, 'as high as usual in the open');
console.log('Ruin camera: stays under the upper floor while it is inside.');
