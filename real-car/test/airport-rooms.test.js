/* node --test real-car/test/ — on foot: in at the terminal's west door and
 * out by its gate, up the tower to the cab, and into the hangar. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

let now = 0;              /* the doors swing by the clock */
const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
  apply: () => ink, set: () => true });
const window = { RC: {} };
vm.createContext(Object.assign(window, { window, console, performance: { now: () => now },
  document: { getElementById: () => null, body: ink,
    createElement: () => ({ getContext: () => ink, style: {}, appendChild() {} }) } }));
for (const name of ['vendor/three.min', 'models/airport', 'models/terminal-fittings', 'models/tower-cabin',
  'models/buildings', 'models/house-stairs', 'models/shop-interiors', 'models/shop-upper-floors', 'shop-access', 'building-access',
  'models/airport-rooms', 'homes']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), window);
}
const RC = window.RC;
const THREE = window.THREE;
RC.player = { state: { mode: 'foot', pos: new THREE.Vector3() }, touch: () => false };

function place(shell) {
  new THREE.Scene().add(shell);
  shell.position.x = 100 * RC.homes.list.length;   /* apart from each other */
  shell.updateMatrixWorld(true);
  const ps = RC.player.state;
  RC.buildingAccess.register(shell.name === 'airport-terminal' ? 'airport.terminal'
    : shell.name === 'control-tower' ? 'airport.controlTower' : 'buildings.airportHangar', shell);
  const home = RC.homes.list[RC.homes.list.length - 1];
  const world = (x, z) => shell.localToWorld(new THREE.Vector3(x, 0, z));
  return {
    home,
    put(x, z) { ps.pos.copy(world(x, z)); RC.homes.update(0.1); },
    walk(x, z) {
      const end = world(x, z);
      for (let i = 0; i < 600; i++) {
        const dx = end.x - ps.pos.x, dz = end.z - ps.pos.z, far = Math.hypot(dx, dz);
        if (far < 0.05) return true;
        const s = Math.min(0.08, far) / far, to = { x: ps.pos.x + dx * s, z: ps.pos.z + dz * s };
        RC.homes.move({ x: ps.pos.x, z: ps.pos.z }, to);
        ps.pos.x = to.x; ps.pos.z = to.z;
        now += 50;
        RC.homes.update(0.05);
      }
      return false;
    },
    open() {
      RC.homes.action(ps.pos).run();
      for (let i = 0; i < 40; i++) { now += 100; RC.homes.update(0.1); }
    }
  };
}

test('the terminal: in at the west door, out to the apron by the gate', () => {
  const p = place(RC.models.airport.terminal());
  p.put(0, 11);
  assert.ok(!p.walk(0, 5), 'through the shut door');
  p.put(0, 11);
  p.open();
  assert.ok(p.walk(0, 5), 'in at the door');
  assert.ok(p.walk(5.5, 5), 'across the hall to the gate');
  assert.ok(p.walk(8.6, 5), 'out by the gate');
});

test('the tower: in at the west door and up to the cab', () => {
  const p = place(RC.models.airport.controlTower());
  p.put(0, 3.8);
  p.open();
  assert.ok(p.walk(0, 2.4) && p.walk(0, 1.6), 'in');
  for (let k = 0; k < 3; k++) {
    for (const [x, z] of [[-1.43, 1.55], [-1.43, -1.6], [0, -1.6], [0, 1.6]]) {
      assert.ok(p.walk(x, z), 'flight ' + k + ' at ' + x + ', ' + z);
    }
  }
  assert.ok(RC.homes.height() > 9, 'height ' + RC.homes.height());
});

test('the hangar: its doors slide open and the floor is walkable', () => {
  const p = place(RC.models.buildings.airportHangar());
  const hd = p.home.shell.userData.frontDoor.opening.z;
  p.put(0, hd + 1.2);
  assert.ok(!p.walk(0, 0), 'through the shut doors');
  p.put(0, hd + 1.2);
  p.open();
  assert.ok(p.walk(0, 0), 'in');
});

test('the hangar: open sliding doors leave no swinging leaf in the mouth', () => {
  const p = place(RC.models.buildings.airportHangar());
  const hd = p.home.shell.userData.frontDoor.opening.z;
  p.put(0, hd + 1.2);
  p.open();
  /* one step straight in at x -0.5, where a swinging-leaf model would hang */
  p.put(-0.5, hd - 0.5);
  const end = p.home.shell.localToWorld(new THREE.Vector3(-0.5, 0, hd - 0.58));
  const to = { x: end.x, z: end.z };
  RC.homes.move({ x: RC.player.state.pos.x, z: RC.player.state.pos.z }, to);
  RC.player.state.pos.x = to.x;
  RC.player.state.pos.z = to.z;
  const at = p.home.shell.worldToLocal(RC.player.state.pos.clone());
  assert.ok(at.z < hd - 0.55, 'the step in was blocked at z ' + at.z.toFixed(2));
  assert.ok(Math.abs(at.x + 0.5) < 0.05, 'shoved sideways to x ' + at.x.toFixed(2));
});
