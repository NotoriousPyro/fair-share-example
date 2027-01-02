/* node --test real-car/test/*.test.js — the inner columns are drawn where the
 * damage model has them, stop a walker while they stand and no longer once
 * they are gone (js/models/interior-columns.js). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

test('a standing column is drawn and stops him; a broken one falls and lets him by', () => {
  const context = { console, THREE, Math, RC: { models: {}, core: { scene: new THREE.Scene() } } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(__dirname + '/../js/models/interior-columns.js', 'utf8'), context);
  const RC = context.RC;
  const floors = [];
  RC.structuralDebris = { body: (m, o) => floors.push(o.floor) };
  const body = new THREE.Group();
  body.name = 'hospital';
  body.position.set(100, 0, 50);
  body.userData.structure = { columns: {} };
  let standing = [true, true], version = 0;
  RC.buildingDamage = { version: () => version, revision: () => 0, busy: () => false,
    columns: () => [0, 1].map(level => ({ level, standing: standing[level],
      a: new THREE.Vector3(6, level * 4, 6), b: new THREE.Vector3(6, level * 4 + 4, 6) })) };
  RC.camera = { camera: { position: new THREE.Vector3(100, 2, 50) } };
  RC.interiorColumns.add(body);
  RC.interiorColumns.update();
  const mesh = RC.core.scene.getObjectByName('interior-columns');
  assert.strictEqual(mesh.count, 2);
  const shot = () => new THREE.Raycaster(new THREE.Vector3(100, 2, 56), new THREE.Vector3(1, 0, 0))
    .intersectObject(mesh).length > 0;
  mesh.updateMatrixWorld();
  assert.ok(shot(), 'a shot stops on it');
  const solid = () => { const list = []; RC.interiorColumns.solids(106, 56, o => list.push(o)); return list; };
  assert.deepStrictEqual(solid().map(o => [o.x, o.z, o.column.index]), [[106, 56, 0]], 'the ground floor only');
  const into = () => ({ x: 106.1, z: 56 });
  let pos = into();
  RC.interiorColumns.push(pos);
  assert.ok(pos.x >= 106.5, 'kept out: ' + pos.x);
  /* upstairs his pos.y stays the street's: the floor he is on counts */
  standing = [true, false];
  version = 1;
  RC.interiorColumns.update();
  RC.hospitalFloors = { active: true, height: 4 };
  let upstairs = into();
  RC.interiorColumns.push(upstairs);
  assert.deepStrictEqual(upstairs, into(), 'the column on his floor is gone');
  RC.hospitalFloors = { surfaces: () => [4, 8] };
  assert.strictEqual(floors[0](106, 56, 6), 4, 'a length from upstairs lands on its floor');
  assert.strictEqual(floors[0](106, 56, 2), 0);
  delete RC.hospitalFloors;

  assert.strictEqual(solid().length, 1);
  standing = [false, false];
  version = 2;
  assert.deepStrictEqual(solid(), [], 'gone at once, before the next frame');
  RC.interiorColumns.update();
  pos = into();
  RC.interiorColumns.push(pos);
  assert.deepStrictEqual(pos, into());
  assert.ok(!shot(), 'nothing left to shoot');
  assert.strictEqual(RC.core.scene.children.length, 5, 'each of the two came down in two pieces');
  standing = [true, true];
  version = 3;
  RC.interiorColumns.update();
  assert.strictEqual(RC.core.scene.children.length, 1, 'repaired: the pieces are gone');
});
