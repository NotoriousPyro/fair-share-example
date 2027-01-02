/* node --test real-car/test/ — the walk-in bank. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('the door lets one in, the vault opens, cash goes once and a new round puts all back', () => {
  let down = false;
  const ps = { mode: 'foot', pos: new THREE.Vector3(0, 0, 30) };
  const RC = { player: { state: ps }, car: { refreshObstacles() {} },
    buildingDamage: { fallen: () => down } };
  const context = { window: { RC }, RC, THREE, document: { createElement: () => ({
    getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }) } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/models/bank.js'), 'utf8'), context);
  const bank = context.window.RC.models.bank, root = bank.create(), scene = new THREE.Group();
  scene.add(root);
  const solidAt = (x, z) => root.userData.blocks.some(b => Math.abs(x - b.x) < b.hx && Math.abs(z - b.z) < b.hz);
  assert.ok(!solidAt(0, 5.35), 'the doorway is open');
  assert.ok(solidAt(4, 5.35) && solidAt(-4.9, -2.8), 'the front and the shut vault are not');
  assert.ok(!solidAt(5.6, -0.4), 'one can pass behind the counter');

  /* the queue rope, the cabinets and the plants stop a walker too */
  [0.4, 1.0, 2.35, 3.0].forEach(z => assert.ok(solidAt(2.4, z), 'rope at ' + z));
  [1.0, 2.1, 3.2].forEach(x => assert.ok(solidAt(x, -5.0), 'cabinet at ' + x));
  assert.ok(solidAt(6.2, 4.6) && solidAt(-6.2, 4.6), 'plants');
  [-4.82, -1.05, 2.72].forEach(x => assert.ok(solidAt(x, -1.7), 'teller chair at ' + x));
  assert.ok(solidAt(4.4, -4.7) && solidAt(-5, -4.9), "manager's chair and vault shelves");
  assert.ok(!solidAt(0, 2) && !solidAt(3.5, 2) && !solidAt(2.4, 3.8), 'the way round stays');

  ps.pos.set(-4.9, 0, -2);
  bank.vaultLocked = true;
  bank.update(1);
  assert.ok(solidAt(-4.9, -2.8));
  bank.vaultLocked = false;
  bank.update(1);
  assert.ok(!solidAt(-4.9, -2.8));

  const all = bank.loot();
  assert.ok(all.some(l => l.kind === 'vault') && all.some(l => l.kind === 'drawer'));
  assert.ok(bank.take('vault-1'));
  assert.ok(!bank.take('vault-1'));

  down = true;
  bank.update(0.1);
  assert.strictEqual(root.userData.blocks, null);
  assert.strictEqual(bank.loot().length, 0);
  down = false;
  bank.reset();
  assert.ok(solidAt(-4.9, -2.8) && root.userData.solids.length > 0);
  assert.ok(bank.loot().every(l => !l.taken));
});

test('from the hall the town shows through the front, and over the walls with the roof off', () => {
  const RC = {};
  const context = { window: { RC }, RC, THREE, document: { createElement: () => ({
    getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }) } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/models/bank.js'), 'utf8'), context);
  const bank = context.window.RC.models.bank, root = bank.create();
  root.position.set(100, 0, 0);
  root.updateMatrixWorld(true);
  const eye = new THREE.Vector3(100, 1.7, 0);
  const sees = (x, y, z) => bank.shelter(eye).openings.some(b =>
    b.containsPoint(new THREE.Vector3(100 + x, y, z)));
  assert.strictEqual(bank.shelter(eye).building, root);
  assert.ok(sees(4, 2, 5.4), 'a shop window');
  assert.ok(!sees(0, 2, -5.5) && !sees(0, 8, -5.5), 'the back wall, and above it while roofed');
  root.children.find(c => c.getObjectByName('bank-roof')).visible = false;
  assert.ok(sees(0, 8, -5.5), 'over the back wall');
  assert.strictEqual(bank.shelter(new THREE.Vector3(100, 1.7, 9)), null, 'outdoors');
});
