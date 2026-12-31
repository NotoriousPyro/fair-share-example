/* node --test real-car/test/ — the walk-in bank. */
'use strict';
const test = require('node:test');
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
