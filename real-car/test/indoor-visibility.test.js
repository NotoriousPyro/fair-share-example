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
  RC.buildingDamage = { harmed: () => harmed };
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
  assert.strictEqual(drawn(), all, 'a damaged barn may have holes');
});
