/* Porch posts of the homes. Run: node --test (from real-car/). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

const context = { console };
context.window = context.self = context;
vm.createContext(context);
['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/structural-parts.js'].forEach(function (file) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
});
const { structuralParts: parts, models } = context.RC;

function home(kind) {
  const plan = models.buildings.homePlans[kind];
  return { name: 'home', userData: { kind, plan, floorY: plan.floorY } };
}

test('no farmhouse post stands inside what stops a car', function () {
  const farm = home('farmhouse');
  const walls = parts.walls(farm);
  assert.strictEqual(walls.length, 2);
  for (const post of parts.posts(farm)) {
    for (const box of walls) {
      assert.ok(Math.abs(post.x - box.x) > box.hx || Math.abs(post.z - box.z) > box.hz,
        'post at ' + post.x + ' is covered');
    }
  }
});

test('the other homes keep their one box', function () {
  for (const kind of ['cottage', 'bungalow', 'ranch']) assert.strictEqual(parts.walls(home(kind)), null);
});

test('every home has posts that can break, brick piers the hardest', function () {
  const strength = (kind) => parts.posts(home(kind))[0].joules;
  for (const kind of ['cottage', 'farmhouse', 'ranch', 'bungalow']) assert.ok(strength(kind) > 0, kind);
  assert.ok(strength('bungalow') > 2 * strength('cottage'));
});

test('what breaks off a tinted porch is the colour it was painted, not its underside tint', function () {
  const { THREE, RC } = context;
  const paint = [0.5, 0.4, 0.3];
  RC.core = { scene: new THREE.Scene() };
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/building-damage.js'), 'utf8'), context);
  const house = new THREE.Object3D();
  house.name = 'home';
  Object.assign(house.userData, home('cottage').userData);
  RC.core.scene.add(house);
  /* a post, every face tinted by the way it looks */
  const post = parts.posts(house)[0];
  const floor = house.userData.plan.floorY;
  /* turned so that a face looking down comes first, where the colour is sampled */
  const geo = new THREE.BoxGeometry(2.4, post.r, post.r).toNonIndexed().rotateZ(-Math.PI / 2);
  const n = geo.attributes.normal, colour = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const tint = models.buildings.undersideTint(n.getY(i));
    colour.set(paint.map((v, c) => v * tint[c]), i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  const timber = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  timber.userData.undersideTint = true;
  timber.position.set(post.x, floor + 1.3, post.z);
  house.add(timber);
  assert.ok(parts.strike(house, 0, 1e6, { x: 0, z: 1 }) > 0, 'the post broke');
  let checked = 0;
  RC.core.scene.traverse(function (o) {
    if (!o.isMesh || !o.userData.weaponEffect) return;
    const got = o.geometry.attributes.color;
    for (let i = 0; i < got.count; i++, checked++) {
      [got.getX(i), got.getY(i), got.getZ(i)].forEach(function (v, c) {
        assert.ok(Math.abs(v - paint[c]) < 0.03, 'corner ' + i + ' is ' + v + ', painted ' + paint[c]);
      });
    }
  });
  assert.ok(checked > 50, 'stump and post were looked at');
  parts.clear();
  delete RC.buildingDamage;
});
