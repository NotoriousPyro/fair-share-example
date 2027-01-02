/* node --test — on a graphics card traffic's repeated parts are drawn once
 * for all, but never a glazed skin: see-through things are sorted by their
 * own distance. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('a glazed skin keeps its own draw when the rest of the car is batched', () => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2, 12);
  camera.updateMatrixWorld();
  let drawn;
  const renderer = { render() {
    drawn = [];
    scene.traverseVisible(o => { if (o.isMesh) drawn.push(o.name); });
  } };
  const RC = { vehicleEntry: {}, car: { state: { pos: { x: 0, z: 0 } } },
    core: { weak: false, renderer, scene }, data: { graph: { nodes: {}, edges: [] } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/traffic.js'), 'utf8'),
    { window: { RC }, RC, THREE });

  const car = new THREE.Group();
  for (const name of ['body', 'body-paint', 'contact-shadow', 'wheel-front-left',
    'wheel-front-right', 'wheel-back-left', 'wheel-back-right']) {
    const material = new THREE.MeshStandardMaterial();
    material.userData.vehicleGlass = name === 'body';
    const part = new THREE.Mesh(new THREE.BoxGeometry(), material);
    part.name = name;
    car.add(part);
  }
  scene.add(car);
  RC.traffic.init(scene);
  RC.traffic.vehicles.push({ type: 'sedan', pulled: true, x: 0, z: 0, speed: 0, mesh: car });
  RC.traffic.update(0.1);
  renderer.render(scene, camera);
  assert.ok(drawn.includes('body'), 'the glazed skin draws itself');
  assert.ok(!drawn.includes('wheel-front-left'), 'the wheels are batched');
});
