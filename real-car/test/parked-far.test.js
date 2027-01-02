'use strict';
/* On a graphics card a parked car across town is one plain shape, and its
 * own model again near by or once it has been knocked (js/car-lod.js). */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

test('only a far parked car is swapped for its one-mesh copy', () => {
  const camera = new THREE.PerspectiveCamera();
  const context = { THREE, RC: { core: { renderer: { render() {} } }, camera: { camera } } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/car-lod.js'), 'utf8'), context);
  const RC = context.RC, scene = new THREE.Scene();
  const box = () => new THREE.Mesh(new THREE.BoxGeometry(2, 1, 4), new THREE.MeshStandardMaterial());
  function car(unmerge) {
    const group = new THREE.Group();
    group.userData = { paint: [1, 0, 0], unmerge };
    group.add(box());
    scene.add(group);
    RC.carLod.attach(group, () => new THREE.Group().add(box()));
    return group;
  }
  const parked = car(() => {}), other = car();
  const copy = g => g.children.find(c => c.name === 'lod-twin');
  function seenFrom(z) {
    camera.position.set(0, 2, z);
    RC.carLod.update();
    RC.carLod.update();
    return [parked, other].map(g => !!copy(g) && copy(g).visible);
  }
  assert.deepStrictEqual(seenFrom(20), [false, false]);
  assert.strictEqual(copy(parked), undefined, 'no copy is made until one is wanted');
  assert.deepStrictEqual(seenFrom(300), [true, false]);
  assert.strictEqual(parked.getObjectByName('lod-full').visible, false, 'never both');
  assert.deepStrictEqual(seenFrom(20), [false, false]);
  const down = new THREE.Raycaster(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, -1, 0));
  parked.updateMatrixWorld(true);
  assert.strictEqual(down.intersectObject(copy(parked), false).length, 0, 'a hidden copy stops no shot');
  seenFrom(300);
  delete parked.userData.unmerge;
  assert.deepStrictEqual(seenFrom(300), [false, false], 'a knocked car keeps its own model');
  assert.strictEqual(parked.getObjectByName('lod-full').visible, true);
});
