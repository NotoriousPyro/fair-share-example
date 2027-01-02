/* A struck wall reads its colours whatever its materials are.
   Run: node --test (from real-car/). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

const context = { console, performance };
context.window = context.self = context;
vm.createContext(context);
['js/vendor/three.min.js', 'js/models/wall-courses.js', 'js/models/breach-lining.js', 'js/models/interior-damage.js'].forEach(function (file) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
});
const { RC, THREE } = context;

const paper = () => new THREE.MeshBasicMaterial({ color: 0xddd3bf });

/* The wall upstairs, 0.2 m behind the front, loses a piece: returns what is
   drawn on it then. */
function lining(geometry, material) {
  const body = new THREE.Group(), inside = new THREE.Group(), upper = new THREE.Group();
  body.name = 'home';
  body.userData = { floorY: 0.3 };
  new THREE.Scene().add(body, inside);
  const wall = new THREE.Mesh(geometry, material);
  wall.position.set(0, 3.5, 3.8);
  upper.add(wall);
  inside.add(new THREE.Group(), upper);
  inside.userData.rooms = [{ x0: -3, x1: 3, z0: 0, z1: 3.8 }];
  inside.updateMatrixWorld(true);
  const face = { i: 0, axis: 0, plane: 4, nx: 0, nz: 1 };
  const gone = { detached: true, face, row: 12, col: 3, damage: 1, lo: [1, 3.3, 3.86], hi: [1.5, 3.7, 4],
    center: new THREE.Vector3(1.25, 3.5, 3.93), size: new THREE.Vector3(0.5, 0.4, 0.14) };
  RC.models.interiorDamage.clear();
  RC.homes = { list: [{ shell: body, inside, upper: [upper] }] };
  RC.buildingDamage = { straight: (b, work) => work(), indoors: () => null, timber: () => false,
    unbent: (b, m) => m.geometry, carve: function* () { return null; } };
  RC.models.fracturedWall = { pieces: () => new Map([['a', gone]]) };
  RC.models.interiorDamage.struck(body);
  for (let i = 0; i < 100; i++) RC.models.interiorDamage.update();
  const marks = body.parent.children.find(o => o.name === 'interior-damage');
  return Array.from(marks.geometry.attributes.position.array).concat(
    Array.from(marks.geometry.attributes.color.array));
}

/* the left and right half of the wall, as two groups of one shape */
function halves(left, right) {
  const geo = new THREE.PlaneGeometry(6, 2, 2, 1);
  geo.clearGroups();
  geo.addGroup(0, 6, left);
  geo.addGroup(6, 6, right);
  return geo;
}

test('one material covers every group: they only choose what is drawn', function () {
  const whole = lining(new THREE.PlaneGeometry(6, 2, 2, 1), paper());
  assert.deepStrictEqual(lining(halves(2, 1), paper()), whole);
});

test('a group without a material is not drawn, and the rest of the wall still is', function () {
  const geo = halves(0, 1), bare = new THREE.PlaneGeometry(3, 2).translate(-1.5, 0, 0);
  assert.deepStrictEqual(lining(geo, [paper()]), lining(bare, paper()));
});
