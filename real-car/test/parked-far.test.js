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

test('the player\'s own car is one shape when left far off, never while driven', () => {
  const camera = new THREE.PerspectiveCamera();
  let health = 100;
  const context = { THREE, RC: { core: { renderer: { render() {} } }, camera: { camera },
    car: { health: { max: 100, of: () => health } }, player: { state: { mode: 'foot' } } } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/car-lod.js'), 'utf8'), context);
  const RC = context.RC;
  const box = () => new THREE.Mesh(new THREE.BoxGeometry(2, 1, 4), new THREE.MeshStandardMaterial());
  const root = new THREE.Group(), model = new THREE.Group(), paint = box();
  paint.name = 'body-paint';
  paint.material.color.setHex(0x123456);
  model.add(paint);
  root.add(model);
  new THREE.Scene().add(root);
  let colour;
  RC.garagePaint = { colourOf: m => m.getObjectByName('body-paint').material.color.getHex() };
  RC.models = { vehicles: { standIn: c => { colour = c; return new THREE.Group().add(box()); } } };
  RC.carLod.attachOwn(model, root);
  const full = () => (model.getObjectByName('lod-full') || model).visible;
  function seenFrom(z) {
    camera.position.set(0, 2, z);
    RC.carLod.update();
    return !full();
  }
  assert.strictEqual(seenFrom(20), false);
  assert.strictEqual(seenFrom(300), true);
  assert.strictEqual(colour, 0x123456);
  RC.player.state = { mode: 'driving', car: { mesh: root } };
  assert.strictEqual(seenFrom(300), false, 'whole at once when he is back in it');
  RC.player.state = { mode: 'foot' };
  assert.strictEqual(seenFrom(300), true);
  health = 60;
  assert.strictEqual(seenFrom(300), false, 'a hurt car keeps its own model');
  health = 100;
  seenFrom(300);
  paint.material.color.setHex(0x654321);
  RC.carLod.repaint(root);
  assert.strictEqual(full(), true);
  seenFrom(300);
  assert.strictEqual(colour, 0x654321, 'made again after a respray');
});
