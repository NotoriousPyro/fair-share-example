'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const harm = [], shoves = [], traffic = { vehicles: [], wrecks: [] };

test('a captured tank stops at walls, lets its driver out on a free side and shrugs off harm', () => {
  const calls = [];
  let wall = [], mode = 'foot';
  const vec = (x = 0, z = 0) => ({ x, y: 0, z, copy(o) { this.x = o.x; this.z = o.z; return this; } });
  const state = { pos: vec(), heading: 0, speed: 0 };
  const tank = { state, group: { position: state.pos, userData: {} }, bounds: { halfWidth: 1.8, halfLength: 3.5 },
    corners: () => [{ x: state.pos.x, z: state.pos.z - 3.5 }],
    drive(dt, input) { state.speed = input.throttle * 4; state.pos.z -= state.speed * dt; },
    update() {}, aim() {} };
  let input = { throttle: 1 }, stop = null;
  const RC = {
    car: { solidsNear: () => wall, groundHeight: () => 0, health: { state: () => 'ok', damage: (m, n) => harm.push(n) },
      shoveVehicle: (v, dx, dz) => { shoves.push([dx, dz]); return !v.jammed; } },
    traffic, police: { roadblocks: [] },
    player: { state: { get mode() { return mode; }, pos: vec() }, touch: () => false,
      board() { mode = 'tank'; }, alight(at) { mode = 'foot'; calls.push(at); } },
    core: { input: { state: () => input }, scene: { add() {}, remove() {} } },
    camera: { setMode() {}, snap() {}, update() { throw stop; } },
    hud: { flash() {} }, app: { getState: () => 'play' }
  };
  const any = () => ({ style: {}, addEventListener() {} });
  const context = { window: { RC, addEventListener() {} }, RC,
    document: { createElement: any, body: { appendChild() {}, classList: { toggle() {} } } },
    THREE: { Mesh: function () {}, RingGeometry: function () {}, MeshBasicMaterial: function () {} } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/tank-drive.js'), 'utf8'), context);
  const drive = context.window.RC.tankDrive;
  const step = () => { stop = new Error('seen enough'); assert.throws(() => drive.update(0.05), /seen enough/); };

  assert.ok(drive.take(tank));
  assert.ok(tank.group.userData.armour < 0.2);
  step();
  assert.ok(state.pos.z < 0);
  /* a car in its way is shoved aside and broken, and one that cannot give
     way stops it */
  const car = { mesh: { parent: {}, position: { x: 0.5, z: state.pos.z - 4 } } };
  traffic.vehicles.push(car);
  let z = state.pos.z;
  step();
  assert.ok(state.pos.z < z, 'drives on into it');
  assert.ok(shoves[0][0] > 0 && harm[0] > 0, 'to the side it stands on');
  car.jammed = true;
  car.mesh.position.z = state.pos.z - 4;
  z = state.pos.z;
  step();
  assert.strictEqual(state.pos.z, z);
  traffic.vehicles.pop();
  step();
  const at = state.pos.z;
  wall = [{ x: 0, z: at - 4.2, cos: 1, sin: 0, hx: 3, hz: 0.6 }];
  step();
  step();
  assert.ok(state.pos.z >= at - 0.2, 'stopped short of the wall');
  assert.strictEqual(state.speed, 0);

  /* a wall along the right side: he climbs out on the left */
  wall = [{ x: state.pos.x - 2.8, z: state.pos.z, cos: 1, sin: 0, hx: 0.5, hz: 5 }];
  assert.ok(drive.leave());
  assert.ok(calls[0].x > 0);
  assert.strictEqual(drive.reach({ x: 30, z: 0 }), null);
});
