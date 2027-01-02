'use strict';
/* From inside, with no opening in view, the town is left out of the picture
 * and is back right after (js/world/indoor-visibility.js). */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

test('the town is left out only while no opening is in view', () => {
  const context = { THREE, RC: {} };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/world/indoor-visibility.js'), 'utf8'), context);
  const RC = context.RC;
  const named = (object, name) => Object.assign(object, { name });
  const scene = new THREE.Scene(), world = named(new THREE.Group(), 'world');
  const barn = new THREE.Mesh(new THREE.BoxGeometry(20, 10, 12));
  const street = new THREE.Group(), lamp = new THREE.Group(), post = new THREE.Mesh(), bulb = new THREE.PointLight();
  lamp.add(post, bulb);
  const yard = new THREE.Mesh(new THREE.BoxGeometry(40, 0.02, 40));
  yard.position.y = -5;
  world.add(barn, street, lamp, yard);
  const car = new THREE.Group();
  car.userData.size = {};
  car.position.set(100, 0, 0);
  const smoke = new THREE.Mesh();
  scene.add(world, car, smoke);
  /* one window, ahead of whoever looks down -z */
  const window_ = new THREE.Box3(new THREE.Vector3(-1, 1, -6), new THREE.Vector3(1, 2, -6));
  RC.farm = { shelter: () => ({ building: barn, keep: [], openings: [window_] }) };
  let harmed = false;
  let holes = null;
  RC.buildingDamage = { harmed: () => harmed, sightHoles: () => holes };
  const camera = new THREE.PerspectiveCamera(60, 1.6, 0.1, 500);
  camera.position.set(0, 1.5, 0);
  const things = { barn, street, post, bulb, car, smoke, yard };
  function drawn() {
    let during;
    RC.indoorVisibility.render({ render: () => {
      during = Object.keys(things).filter(k => things[k].visible && things[k].parent.visible);
    } }, scene, camera);
    assert.ok(Object.values(things).every(o => o.visible), 'all back after the draw');
    return during.join();
  }
  const all = Object.keys(things).join();
  assert.strictEqual(drawn(), all, 'the window is in view');
  camera.rotation.y = Math.PI;
  assert.strictEqual(drawn(), 'barn,bulb,smoke,yard', 'a wall: lights, the yard and what is about stay');
  harmed = true;
  assert.strictEqual(drawn(), all, 'nobody knows what the damage left');
  /* in the barn's own frame: one hole ahead of whoever looks down -z */
  barn.position.x = 2;
  holes = [[-3, -1, 1, 2, -6, -6]];
  assert.strictEqual(drawn(), 'barn,bulb,smoke,yard', 'facing an intact wall, the damage behind');
  camera.rotation.y = 0;
  holes = [[-3, -1, 1, 2, 6, 6]];
  assert.strictEqual(drawn(), all, 'the window is in view');
  RC.farm.shelter = () => ({ building: barn, keep: [], openings: [] });
  assert.strictEqual(drawn(), 'barn,bulb,smoke,yard', 'the hole is behind');
  camera.rotation.y = Math.PI;
  assert.strictEqual(drawn(), all, 'the street shows through the breach');
  RC.farm.shelter = () => ({ building: barn, keep: [], openings: [window_] });
  barn.position.x = 0;
  harmed = false;
  RC.farm.shelter = () => ({ building: barn, keep: [], openings: [window_], shade: 5 });
  const next = things.next = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
  next.position.x = 13;
  world.add(next);
  assert.strictEqual(drawn(), 'barn,bulb,smoke,yard,next', 'a neighbour close by still shades the room');
});

test('a home tells its windows, its glass and its door, from its ground floor only', () => {
  const context = { THREE, RC: { models: {} } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/homes.js'), 'utf8'), context);
  const homes = context.RC.homes;
  const shell = new THREE.Group();
  shell.position.set(100, 0, 0);
  shell.userData = { floorY: 0, plan: { outline: [[-5, 4], [5, 4], [5, -4], [-5, -4]],
    front: { x: 0, z: 4 }, windows: [[-5, 0, 2, 1, 1]], stairs: null } };
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
  pane.name = 'window-glass';
  pane.position.set(2, 1.5, -4);
  shell.add(pane);
  homes.add('100,0', 'cottage', shell);
  const eye = new THREE.Vector3(100, 1.7, 0);
  assert.strictEqual(homes.shelter(eye), null, 'its rooms are not ready');
  const inside = homes.list[0].inside = new THREE.Group();
  const spot = homes.shelter(eye);
  assert.strictEqual(spot.building, shell);
  assert.strictEqual(spot.keep[0], inside);
  const open = (x, y, z) => spot.openings.some(box => box.containsPoint(new THREE.Vector3(100 + x, y, z)));
  assert.ok(open(-5, 1.5, 0), 'the window of the plan');
  assert.ok(open(2, 1.5, -4), 'glass the plan does not tell of');
  assert.ok(open(0, 1, 4), 'the front door');
  assert.ok(!open(5, 1.5, 0), 'a bare wall');
  assert.strictEqual(homes.shelter(new THREE.Vector3(100, 4, 0)), null, 'above the ceiling');
  assert.strictEqual(homes.shelter(new THREE.Vector3(104.9, 1.7, 0)), null, 'in the wall');
  assert.strictEqual(homes.shelter(new THREE.Vector3(100, 1.7, 6)), null, 'outdoors');
});

test('through a window only what can be seen there, or throws its shadow there, is drawn', () => {
  const context = { THREE, RC: {} };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/world/indoor-visibility.js'), 'utf8'), context);
  const RC = context.RC;
  const scene = new THREE.Scene(), world = Object.assign(new THREE.Group(), { name: 'world' });
  const house = new THREE.Mesh(new THREE.BoxGeometry(8, 4, 8));
  const building = (x, z) => {
    const lod = new THREE.LOD();
    const block = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4));
    block.position.y = 2;
    lod.addLevel(block, 0);
    lod.position.set(x, 0, z);
    world.add(lod);
    return lod;
  };
  const ahead = building(0, -40), aside = building(40, -30), behind = building(0, 40);
  const car = Object.assign(new THREE.Group(), { userData: { size: { x: 2, z: 4, height: 1.5 } } });
  car.position.set(40, 0, -30);
  const batch = new THREE.Group();          /* nobody knows where its things are */
  world.add(house, batch);
  scene.add(world, car);
  world.updateMatrixWorld(true);
  RC.farm = { shelter: () => ({ building: house, keep: [],
    openings: [new THREE.Box3(new THREE.Vector3(-0.5, 1, -4), new THREE.Vector3(0.5, 2, -4))] }) };
  const camera = new THREE.PerspectiveCamera(75, 1.6, 0.1, 500);
  camera.position.set(0, 1.5, 0);
  const drawn = () => {
    let during;
    RC.indoorVisibility.render({ render: () => {
      during = [ahead, aside, behind, car, batch].map(o => o.visible);
    } }, scene, camera);
    return during;
  };
  assert.deepStrictEqual(drawn(), [true, false, false, false, true]);
  car.position.set(1, 0, -20);
  assert.deepStrictEqual(drawn(), [true, false, false, true, true], 'it drives past the window');
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.position.set(40, 2, -30);
  sun.target.position.set(0, -3, -30);      /* low, from the side */
  scene.add(sun);
  assert.deepStrictEqual(drawn(), [true, true, false, true, true], 'its shadow reaches into view');
  scene.remove(sun);
  /* only its front is built, well to the side; the rest of it reaches into view */
  const shop = building(12, -10);
  shop.userData.size = { x: 30, z: 4, height: 4 };
  world.updateMatrixWorld(true);
  let seen;
  RC.indoorVisibility.render({ render: () => { seen = shop.visible; } }, scene, camera);
  assert.ok(seen, 'its footprint counts');
});
