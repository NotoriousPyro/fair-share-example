const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');
const window = {};
const context = vm.createContext({ window, THREE, console });
vm.runInContext('var RC = window.RC = {};', context);
for (const name of ['traffic-ground', 'world/parked-ground']) {
  loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
}
const RC = window.RC;

test('a parked car leans with the road, keeps its heading and does not sink twice', () => {
  /* 1 in 10 up towards -z, where it faces at heading 0 */
  RC.pedestrians = { surfaceY: (x, z) => 2 - z * 0.1 };
  for (const yaw of [0, Math.PI]) {
    const car = new THREE.Group();
    car.userData.size = { x: 1.9, z: 4.4 };
    car.position.set(3, 0, 10);
    car.rotation.y = yaw;
    for (let twice = 0; twice < 2; twice++) {
      RC.parkedGround.pose(car);
      assert.ok(Math.abs(car.position.y - 1) < 1e-6);
      assert.ok(Math.abs(car.rotation.y - yaw) < 1e-9);
      car.updateMatrixWorld(true);
      for (const z of [-1.32, 1.32]) {
        const wheel = car.localToWorld(new THREE.Vector3(0.76, 0, z));
        assert.ok(Math.abs(wheel.y - RC.pedestrians.surfaceY(wheel.x, wheel.z)) < 0.01);
      }
    }
  }
});

test('a parked motorbike stands upright on the road', () => {
  RC.pedestrians = { surfaceY: () => 0.3 };
  const bike = new THREE.Group();
  bike.userData.wheels = [-0.7, 0.7].map(z => {
    const wheel = new THREE.Group();
    wheel.position.set(0, 0.3, z);
    bike.add(wheel);
    return wheel;
  });
  bike.rotation.y = 1.2;
  RC.parkedGround.pose(bike);
  assert.strictEqual(bike.rotation.z, 0);
  assert.strictEqual(bike.rotation.x, 0);
  assert.strictEqual(bike.rotation.y, 1.2);
  assert.strictEqual(bike.position.y, 0.3);
});

test("a caller's own ground replaces the walkers', for a car and a bike", () => {
  RC.pedestrians = { surfaceY: () => 0 };
  const car = new THREE.Group();
  car.userData.size = { x: 1.9, z: 4.4 };
  /* a kerb under the right wheels only */
  RC.parkedGround.pose(car, x => (x > 0 ? 0.15 : 0));
  assert.ok(Math.abs(car.position.y - 0.075) < 1e-6);
  assert.ok(car.rotation.z > 0.09, 'leans off the kerb');
  const bike = new THREE.Group();
  bike.userData.wheels = [new THREE.Group(), new THREE.Group()];
  RC.parkedGround.pose(bike, () => 0.4);
  assert.strictEqual(bike.position.y, 0.4);
});
