/* node --test real-car/test/ — the cash and carry is hollow with a real hinged
 * door and authored premises, and the legacy room module registers both shops,
 * dresses their aisles around a known counter and answers inside/counter. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');

function canvasStub() {
  const ctx = new Proxy({}, { get: () => () => ({}), set: () => true });
  return { width: 0, height: 0, getContext: () => ctx };
}

test('the cash and carry is hollow, with a hinged door and authored premises', () => {
  const context = { THREE, document: { createElement: () => canvasStub() } };
  context.window = context;
  context.RC = { models: { buildings: { kit: {
    box(w, h, d, material, x, y, z) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      m.position.set(x, y + h / 2, z);
      return m;
    },
    door(plan, paint, trim, band, put) {
      put(0.03, 2.08, 0.15, new THREE.MeshBasicMaterial(), plan.front.x - 0.48, plan.floorY, plan.front.z - 0.075);
      const hinge = new THREE.Group();
      hinge.name = 'front-door';
      hinge.position.set(plan.front.x - 0.461, plan.floorY, plan.front.z - 0.08);
      return hinge;
    }
  } } } };
  vm.createContext(context);
  loadScript.run(read('models/shops.js'), context);
  const root = context.RC.models.shops.cashAndCarry();
  assert.strictEqual(root.name, 'cash-and-carry');
  const p = root.userData.premises;
  assert.ok(p, 'premises authored');
  assert.strictEqual(p.trade, 'CASH & CARRY');
  assert.deepStrictEqual({ ...p.plan.front }, { x: 3.35, z: 4 });
  assert.strictEqual(p.plan.floorY, 0.08);
  assert.strictEqual(p.plan.outline.length, 4);
  assert.deepStrictEqual({ ...p.room }, { x0: -4.7, x1: 4.7, z0: -3.7, z1: 3.85, height: 3.9, corner: 0 });
  assert.strictEqual(p.jambs.length, 5);
  assert.ok(root.getObjectByName('front-door'), 'a hinged leaf named front-door');
  /* the old solid walls box is gone: no mesh spans the whole footprint */
  let solidBox = false;
  root.traverse(o => {
    if (!o.isMesh || !o.geometry.parameters) return;
    const g = o.geometry.parameters;
    if (g.width === 10 && g.height === 4.35 && g.depth === 8) solidBox = true;
  });
  assert.strictEqual(solidBox, false, 'no solid walls box left');
});

test('the corner shop is hollow, with a hinged door, premises and a stable world door', () => {
  const grad = { addColorStop() {} };
  const ctx = new Proxy({}, {
    get: (t, k) => (k === 'createLinearGradient' || k === 'createRadialGradient') ? () => grad : () => ({}),
    set: () => true
  });
  const context = { THREE, document: { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(read('models/buildings.js'), context);
  const lod = context.RC.models.buildings.shop();
  assert.strictEqual(lod.name, 'shop');
  const full = lod.levels[0].object;
  const p = full.userData.premises;
  assert.ok(p, 'premises authored');
  assert.strictEqual(p.trade, 'CORNER SHOP');
  assert.deepStrictEqual({ ...p.plan.front }, { x: 2.8, z: 6 });
  assert.strictEqual(p.plan.floorY, 0.08);
  assert.strictEqual(p.plan.outline.length, 4);
  assert.ok(full.getObjectByName('front-door'), 'a hinged leaf named front-door');
  /* no solid full-height box left: the ground floor is hollow */
  let solidBox = false;
  full.traverse(o => {
    if (!o.isMesh || !o.geometry.parameters) return;
    const g = o.geometry.parameters;
    if (g.height === 5 && g.width > 9 && g.depth > 9) solidBox = true;
  });
  assert.strictEqual(solidBox, false, 'no solid full-height box left');
  /* the placement rotation keeps the world door and footprint where they were */
  const shell = new THREE.Object3D();
  shell.position.set(-380, 0, -120);
  shell.rotation.y = -Math.PI / 2;
  shell.updateMatrixWorld(true);
  const door = shell.localToWorld(new THREE.Vector3(2.8, 0, 6));
  assert.ok(Math.abs(door.x + 386) < 1e-6 && Math.abs(door.z + 117.2) < 1e-6,
    'world door still at (-386,-117.2), got ' + door.x + ',' + door.z);
  const corner = shell.localToWorld(new THREE.Vector3(-5, 0, -6));
  assert.ok(Math.abs(corner.x + 374) < 1e-6 && Math.abs(corner.z + 125) < 1e-6,
    'world footprint corner still at (-374,-125)');
});

test('the legacy room module provides both shops, dresses aisles and answers inside/counter', () => {
  const provided = {}, dressed = {};
  const context = { THREE };
  context.window = context;
  context.RC = {
    buildingAccess: { provide(model, fn) { provided[model] = fn; } },
    shopInteriors: { dress(trade, fn) { dressed[trade] = fn; } }
  };
  vm.createContext(context);
  loadScript.run(read('models/legacy-shop-rooms.js'), context);
  const L = context.RC.legacyShopRooms;
  assert.ok(L, 'module registers');
  assert.ok(provided['shops.cashAndCarry'] && provided['buildings.shop'], 'both models provided');
  assert.ok(dressed['CASH & CARRY'] && dressed['CORNER SHOP'], 'both trades dressed');

  const premises = { trade: 'CASH & CARRY', room: { x0: -4.7, x1: 4.7, z0: -3.7, z1: 3.85, height: 3.9, corner: 0 } };
  const fake = { userData: { premises }, position: { x: -317, y: 0, z: -150 } };
  const got = provided['shops.cashAndCarry'](fake);
  assert.strictEqual(got.premises, premises, 'hands the shell its own premises');
  assert.strictEqual(provided['buildings.shop']({ userData: {} }), null, 'no premises, stays shut');

  /* the dress stands goods inside the room, around the known counter */
  const puts = [];
  const room = { x0: -4.7, x1: 4.7, z0: -3.7, z1: 3.85, height: 3.9, corner: 0,
    trade: 'CASH & CARRY', door: { x: 3.35, z: 3.85 }, colliders: [],
    put(w, h, d, c, x, y, z, solid) { puts.push({ w, h, d, c, x, y, z, solid }); } };
  dressed['CASH & CARRY'](room);
  assert.ok(puts.length > 30, 'a stocked shop, got ' + puts.length);
  for (const p of puts) {
    assert.ok(p.x - p.w / 2 >= room.x0 - 1e-9 && p.x + p.w / 2 <= room.x1 + 1e-9, 'within the side walls');
    assert.ok(p.z - p.d / 2 >= room.z0 - 1e-9 && p.z + p.d / 2 <= room.z1 + 1e-9, 'within the front and back');
    assert.ok(p.y >= -1e-9 && p.y + p.h <= room.height + 1e-9, 'between floor and ceiling');
  }
  const c = L.counterAt(room);
  assert.deepStrictEqual({ ...c }, { x: -2.1, z: -2.6 });
  assert.ok(puts.some(p => p.solid && Math.abs(p.x - c.x) < 1e-9 && Math.abs(p.z - c.z) < 1e-9), 'the counter stands at counterAt');

  /* inside/counter against a real turned shell */
  const shell = new THREE.Object3D();
  shell.position.set(-317, 0, -150);
  shell.rotation.y = Math.PI / 2;
  shell.userData.premises = premises;
  shell.updateMatrixWorld(true);
  assert.strictEqual(L.inside(shell, { x: -317, z: -150 }), true, 'the middle of the shop is inside');
  assert.strictEqual(L.inside(shell, { x: -307, z: -150 }), false, 'out on the street is not inside');
  const cw = L.counter(shell);
  assert.ok(cw && L.inside(shell, cw), 'the counter stands inside the room');
  assert.ok(Math.hypot(cw.x + 317, cw.z + 150) < 8, 'the counter is in the building');
  assert.strictEqual(L.shellAt('shops.cashAndCarry', -317, -150), fake, 'finds the placed shell');
  assert.strictEqual(L.shellAt('buildings.shop', 0, 0), null, 'no shop out there');
});

test('the till answers only inside the corner shop, at its counter, while aiming', () => {
  const provided = {};
  const save = { robbed: {} };
  const context = { THREE };
  context.window = context;
  context.RC = {
    buildingAccess: { provide(model, fn) { provided[model] = fn; } },
    shopInteriors: { dress() {} },
    app: { getState: () => 'play' },
    player: { state: { mode: 'foot', pos: { x: 0, z: 0 } }, down: false },
    arrest: { active: false },
    weapons: { state: { aiming: true } },
    data: { pois: { shop: { x: -394, z: -120, radius: 10, building: { x: -380, z: -120 } } } },
    save: { load: () => save },
    models: { bank: { inside: () => false } }
  };
  vm.createContext(context);
  loadScript.run(read('models/legacy-shop-rooms.js'), context);
  loadScript.run(read('bank-robbery.js'), context);
  const RC = context.RC;

  /* the corner shop shell, turned as placements.js turns it */
  const shell = new THREE.Object3D();
  shell.position.set(-380, 0, -120);
  shell.rotation.y = -Math.PI / 2;
  shell.userData.premises = { trade: 'CORNER SHOP',
    room: { x0: -4.7, x1: 4.7, z0: -5.7, z1: 5.7, height: 3.54, corner: 0 } };
  shell.updateMatrixWorld(true);
  assert.ok(provided['buildings.shop'](shell), 'the shop registers its premises');
  const L = RC.legacyShopRooms;
  const c = L.counter(shell);
  assert.ok(Math.abs(c.x + 375.4) < 1e-6 && Math.abs(c.z + 122.1) < 1e-6, 'the counter stands inside');

  const at = (lx, lz) => { const v = shell.localToWorld(new THREE.Vector3(lx, 0, lz)); return { x: v.x, z: v.z }; };
  const hint = () => { const h = RC.bankRobbery.hint(); return h ? h.name : null; };

  /* in front of the counter, inside, aiming: the till */
  RC.player.state.pos = at(-2.1, -3.2);
  assert.strictEqual(L.inside(shell, RC.player.state.pos), true);
  assert.strictEqual(hint(), 'Hold up the till');
  /* the same spot with the gun down: nothing, the bank is far away */
  RC.weapons.state.aiming = false;
  assert.strictEqual(hint(), null);
  RC.weapons.state.aiming = true;
  /* out on the street, still aiming: not through the wall */
  RC.player.state.pos = at(2.8, 9);
  assert.strictEqual(L.inside(shell, RC.player.state.pos), false);
  assert.strictEqual(hint(), null);
  /* inside but away from the counter */
  RC.player.state.pos = at(4.0, 5.0);
  assert.strictEqual(L.inside(shell, RC.player.state.pos), true);
  assert.strictEqual(hint(), null);
  /* ammo is sold there too, and not from the street or the car */
  const pois = RC.data.pois.shop, ps = RC.player.state;
  ps.pos = at(-2.1, -3.2);
  assert.strictEqual(L.atCounter('buildings.shop', pois, ps), true);
  assert.strictEqual(L.atCounter('buildings.shop', pois, { mode: 'driving', pos: ps.pos }), false);
  assert.strictEqual(L.atCounter('buildings.shop', pois, { mode: 'foot', pos: at(2.8, 9) }), false);
  /* and once the till is gone, it stays gone */
  RC.player.state.pos = at(-2.1, -3.2);
  save.robbed.bank = [6];
  assert.strictEqual(hint(), null);
});
