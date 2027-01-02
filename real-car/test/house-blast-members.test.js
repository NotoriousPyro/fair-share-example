/* node --test real-car/test/house-blast-members.test.js — a blast or a blow
 * on a house breaks the studs and boards where it lands, at its own height,
 * and spares what is out of reach or behind an intact wall. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town() {
  const context = { console, performance };
  context.window = context.self = context;
  vm.createContext(context);
  ['js/vendor/three.min.js', 'js/world/building-registry.js', 'js/models/support-motion.js',
    'js/models/residential-parts.js', 'js/models/house-structure.js', 'js/building-damage.js'
  ].forEach(file =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context));
  const { RC, THREE } = context;
  const scene = new THREE.Scene();
  RC.core = { scene };
  RC.car = { groundHeight: () => 0 };
  RC.rotorStrike = { update() {} };
  RC.models.fracturedWall = { pieces: () => null, strike: () => ({ hole: true }), update() {},
    changed: () => false, register() {}, clear() {}, punch() {}, restore() {} };
  RC.models.interiorDamage = { struck() {}, update() {}, clear() {}, gap() {} };
  RC.impactDebris = { emit() {} };
  /* a timber home, 8 by 6, two storeys, front on +z */
  function home(x) {
    const g = new THREE.Group();
    g.name = 'home';
    g.position.x = x || 0;
    g.userData.size = { x: 8, z: 6, height: 5.6 };
    g.userData.floorY = 0.3;
    g.userData.wallHeight = 5.3;
    g.userData.storeys = 2;
    g.userData.construction = { walls: 'timber' };
    g.userData.plan = { outline: [[-4, 3], [4, 3], [4, -3], [-4, -3]],
      windows: [],
      front: { x: 1.5, z: 3 } };
    const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 5.6, 0.2),
      new THREE.MeshBasicMaterial());
    wall.position.set(0, 2.8, 3);
    g.add(wall);
    scene.add(g);
    RC.buildingDamage.prepare(g);
    return g;
  }
  const members = () => scene.children.filter(o => o.name === 'member');
  const settle = () => { for (let i = 0; i < 40; i++) RC.buildingDamage.update(0.05); };
  return { RC, THREE, scene, home, members, settle };
}

test('a shell at ground level breaks the studs and boards it hits', () => {
  const { RC, THREE, home, members, settle } = town();
  home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 4.2), 4, 400000);
  settle();
  const pieces = members();
  assert.ok(pieces.length > 0, 'members came loose');
  assert.ok(pieces.every(p => /^f0\//.test(p.userData.id)),
    'only the wall facing the blast: ' + pieces.map(p => p.userData.id).join(','));
  assert.ok(pieces.some(p => /\/s0\//.test(p.userData.id)), 'ground floor members');
});

test('a rocket into the upstairs wall breaks that floor, not the ground floor', () => {
  const { RC, THREE, home, members, settle } = town();
  home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 4.4, 4.2), 4, 400000);
  settle();
  const pieces = members();
  assert.ok(pieces.length > 0, 'members came loose');
  assert.ok(pieces.some(p => /\/s1\//.test(p.userData.id)),
    'upstairs members: ' + pieces.map(p => p.userData.id).join(','));
  assert.ok(pieces.every(p => /^f0\//.test(p.userData.id)), 'the wall facing the blast');
});

test('a distant miss breaks nothing', () => {
  const { RC, THREE, home, members, settle } = town();
  const house = home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 30), 4, 400000);
  settle();
  assert.strictEqual(members().length, 0, 'out of reach');
  assert.ok(!RC.buildingDamage.harmed(house));
  /* near enough to look at, too faded to break: the falloff spares it */
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 6.9), 4, 40000);
  settle();
  assert.strictEqual(members().length, 0, 'faded out before the wall');
});

test('a blow that opens the wall takes the members in the hole with it', () => {
  const { RC, THREE, home, members, settle } = town();
  const house = home(0);
  house.updateMatrixWorld(true);
  RC.buildingDamage.hit(house, { x: 0, z: 3, nx: 0, nz: 1 }, 25, () => null, () => null, 1400);
  settle();
  const pieces = members();
  assert.ok(pieces.length > 0, 'the members in the hole came loose');
  assert.ok(pieces.every(p => /^f0\//.test(p.userData.id)), 'the struck wall only');
});

test('repair puts the house back whole', () => {
  const { RC, THREE, home, members, settle } = town();
  const house = home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 4.2), 4, 400000);
  settle();
  assert.ok(members().length > 0);
  RC.buildingDamage.restore(house);
  settle();
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 4.2), 4, 400000);
  settle();
  assert.ok(members().length > 0, 'hit again after repair, members break again');
});

test('the warhead\'s wide blast sends no single members flying from each house', () => {
  const { RC, THREE, home, members, settle } = town();
  home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 8), 520, 120000);
  settle();
  assert.strictEqual(members().length, 0);
});
