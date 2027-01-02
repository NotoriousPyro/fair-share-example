/* node --test real-car/test/*.test.js — the cabin inside a road car hides
 * past CABIN_FAR metres and returns inside CABIN_NEAR, with hysteresis
 * between, and never while the player drives the car (js/car-lod.js); the
 * cabin and its door cards are tagged for that rule where they are built
 * (js/models/sedan-parts.js). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '../js', f), 'utf8');

function rig() {
  const camera = new THREE.PerspectiveCamera();
  const context = { THREE, RC: { core: { renderer: { render() {} } }, camera: { camera },
    player: { state: { mode: 'foot' } } } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(read('car-lod.js'), context);
  return { RC: context.RC, camera, scene: new THREE.Scene() };
}

test('a road car cabin hides far off, returns near, and never while driven', () => {
  const { RC, camera, scene } = rig();
  const group = new THREE.Group();
  const mat = () => new THREE.MeshStandardMaterial();
  const body = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 4), mat());
  body.name = 'body';
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 2), mat());
  cabin.name = 'sedan-interior';
  cabin.userData.cabinPart = true;
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 1), mat());
  card.name = 'door-lining';
  card.userData.cabinPart = true;
  group.add(body, cabin, card);
  scene.add(group);
  RC.carLod.attach(group, () => new THREE.Group());
  const seen = z => {
    camera.position.set(0, 2, z);
    RC.carLod.update();
    return [cabin.visible, card.visible];
  };
  assert.deepStrictEqual(seen(50), [true, true], 'near, the cabin shows');
  assert.deepStrictEqual(seen(200), [false, false], 'far, it hides');
  assert.deepStrictEqual(seen(85), [false, false], 'inside the band it stays hidden');
  assert.deepStrictEqual(seen(70), [true, true], 'back inside the near distance');
  assert.deepStrictEqual(seen(90), [true, true], 'inside the band it stays shown');
  assert.deepStrictEqual(seen(200), [false, false], 'far again');
  RC.player.state = { mode: 'driving', car: { mesh: group } };
  assert.deepStrictEqual(seen(200), [true, true], 'never hidden while driven');
  RC.player.state = { mode: 'foot' };
  assert.deepStrictEqual(seen(200), [false, false], 'hidden again on foot');
});

test('a cabin that loses its door cards to a split door is collected again', () => {
  const { RC, camera, scene } = rig();
  const group = new THREE.Group();
  const mat = () => new THREE.MeshStandardMaterial();
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.8, 2), mat());
  cabin.name = 'sedan-interior';
  cabin.userData.cabinPart = true;
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 1), mat());
  card.name = 'door-lining';
  card.userData.cabinPart = true;
  group.add(cabin, card);
  scene.add(group);
  RC.carLod.attach(group, () => new THREE.Group());
  camera.position.set(0, 2, 200);
  RC.carLod.update();
  assert.strictEqual(cabin.visible, false);
  group.remove(card);                       /* attachRoad moves the cards away */
  camera.position.set(0, 2, 50);
  RC.carLod.update();
  assert.strictEqual(cabin.visible, true, 'the cabin still follows the distance');
  assert.strictEqual(card.visible, false, 'the detached card is left alone');
});

test('furnish tags the cabin and its door cards for the distance rule', () => {
  const context = { THREE, RC: { models: {
    sedan: () => new THREE.Group(),
    vehicleAccess: { card: () => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 1), new THREE.MeshStandardMaterial());
      m.name = 'door-lining';
      return m;
    } }
  } } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(read('models/sedan-parts.js'), context);
  const RC = context.RC;
  const car = new THREE.Group();
  car.name = 'traffic-sedan';
  car.userData.size = { x: 1.8, z: 4.4, height: 1.5 };
  const model = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1, 4.4), new THREE.MeshStandardMaterial());
  body.name = 'body';
  model.add(body);
  car.add(model);
  new THREE.Scene().add(car);
  RC.models.sedanParts.furnish(car);
  const cabin = model.getObjectByName('sedan-interior');
  assert.ok(cabin, 'furnish adds the cabin');
  assert.ok(cabin.userData.cabinPart, 'the cabin carries the tag');
  const cards = model.children.filter(o => o.name === 'door-lining');
  assert.strictEqual(cards.length, 2, 'both door cards are added');
  assert.ok(cards.every(c => c.userData.cabinPart), 'the cards carry the tag');
});
