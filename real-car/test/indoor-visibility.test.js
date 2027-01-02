'use strict';
/* From inside, with no opening in view, the town is left out of the picture
 * and is back right after (js/world/indoor-visibility.js). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('the town is left out only while no opening is in view', () => {
  const context = { THREE, RC: {} };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/world/indoor-visibility.js'), 'utf8'), context);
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
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/homes.js'), 'utf8'), context);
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
