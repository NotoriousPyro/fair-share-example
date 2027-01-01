const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

const THREE = require('../js/vendor/three.min.js');
const window = {};
const context = vm.createContext({ window, THREE, console });
vm.runInContext('var RC = window.RC = {};', context);
for (const name of ['traffic-ground', 'world/parked-ground']) {
  vm.runInContext(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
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
