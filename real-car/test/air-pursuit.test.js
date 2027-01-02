const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

function load(guest) {
  const scene = new Set(), blasts = [];
  const mesh = {
    rotation: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } },
    position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } },
    userData: { rotorDamage: { failed: false }, update() {}, stopSound() {} }
  };
  const response = { air: false, lastSeen: { x: 0, z: 0 } };
  const RC = {
    lanPopulation: { guest: () => !!guest },
    models: { helicopter: { create: () => mesh } },
    core: { scene: { add: m => scene.add(m), remove: m => scene.delete(m) } },
    car: { groundHeight: () => 0 },
    police: { response: () => response },
    flight: { active: () => false },
    player: { state: { pos: { x: 0, z: 0 } } },
    camera: { camera: { position: {} } },
    daycycle: { isNight: () => false },
    policeSight: { detected: () => false },
    airSearchFlight: { step: (to, pose) => ({ ...pose, x: pose.x + Math.sign(to.x - pose.x) * 20 }) },
    blast: { detonate: at => blasts.push(at) }
  };
  const THREE = { Vector3: function (x, y, z) { Object.assign(this, { x, y, z }); } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/air-pursuit.js', 'utf8'),
    { window: { RC }, RC, THREE });
  return { air: RC.airPursuit, RC, response, mesh, scene, blasts };
}

test('it comes at the air level, leaves when called off and is gone on reset', () => {
  const t = load();
  t.air.update(1);
  assert.equal(t.scene.size, 0);
  t.response.air = true;
  t.air.update(1);
  assert.equal(t.air.units().length, 1);
  t.response.air = false;
  assert.equal(t.air.units().length, 0, 'called off, it sees nothing');
  for (let i = 0; i < 40; i++) t.air.update(1);
  assert.equal(t.scene.size, 0, 'and flies away');
  t.response.air = true;
  t.air.update(1);
  t.air.reset();
  assert.equal(t.scene.size, 0);
});

test('without its rotor it falls, blows up and is not replaced at once', () => {
  const t = load();
  t.response.air = true;
  t.air.update(1);
  t.mesh.userData.rotorDamage.failed = true;
  for (let i = 0; i < 100 && t.scene.size; i++) t.air.update(0.1);
  assert.equal(t.blasts.length, 1);
  assert.equal(t.scene.size, 0);
  t.air.update(1);
  assert.equal(t.scene.size, 0);
});

test('a LAN guest draws the host\'s helicopter, and it goes when the host\'s does', () => {
  const host = load(), guest = load(true);
  host.response.air = true;
  host.air.update(1);
  guest.air.mirror(JSON.parse(JSON.stringify(host.air.row())));
  guest.response.air = true;
  guest.air.update(1);
  assert.equal(guest.scene.size, 1);
  assert.ok(Math.abs(guest.mesh.position.x - host.mesh.position.x) < 0.2);
  assert.equal(guest.air.units().length, 0, 'the copy is not an officer');
  host.air.reset();
  guest.air.mirror(host.air.row());
  guest.air.update(1);
  assert.equal(guest.scene.size, 0);
});

test('a guest\'s copy strikes nothing of its own and shows the host\'s broken rotor', () => {
  const host = load(), guest = load(true);
  let drawn, shown = null;
  guest.mesh.userData.update = (dt, state) => { drawn = state; };
  guest.mesh.userData.applyRotorState = s => { shown = s; };
  host.mesh.userData.rotorState = () => ({ blades: [3.5, 0.4], lift: 0.5, yaw: 1, imbalance: 0.25, failed: true });
  host.response.air = true;
  host.air.update(1);
  assert.equal(host.air.rotor(), null, 'whole blades need no word');
  host.mesh.userData.rotorDamage = { lift: 0.5, yaw: 1, failed: true };
  guest.air.mirror(host.air.row());
  guest.air.mirrorRotor(JSON.parse(JSON.stringify(host.air.rotor())));
  guest.air.update(0.1);
  assert.equal(drawn.remote, true);
  assert.deepEqual(JSON.parse(JSON.stringify(shown)),
    { blades: [3.5, 0.4], lift: 0.5, yaw: 1, imbalance: 0.25, failed: true });
});

function up(t) {
  t.response.air = true;
  t.air.update(1);
}

function down(t) {
  for (let i = 0; i < 200 && t.scene.size; i++) t.air.update(0.1);
  return t.scene.size === 0;
}

test('enough shots bring it down, and it blows up once', () => {
  const t = load();
  up(t);
  for (let i = 0; i < 16; i++) t.air.damage(12);
  t.air.update(0.1);
  assert.equal(t.air.units().length, 1, 'still flying');
  t.air.damage(12);
  t.air.damage(12);
  assert.ok(down(t));
  assert.equal(t.blasts.length, 1);
});

test('a rocket beside it brings it down, one far off leaves it be', () => {
  const t = load();
  up(t);
  const p = t.mesh.position;
  t.air.blast({ x: p.x + 20, y: p.y, z: p.z }, 9, 140, () => false);
  t.air.update(0.1);
  assert.equal(t.air.units().length, 1);
  t.air.blast({ x: p.x + 1, y: p.y + 1.5, z: p.z }, 9, 140, () => true);
  assert.ok(down(t));
});

test('flying into it brings it down, passing by does not', () => {
  const t = load();
  const craft = { mesh: { position: { distanceTo: () => 3 }, apart: 5 } };
  t.RC.flight.crafts = () => [craft];
  t.RC.aircraftHulls = { meshes: [], register() {}, volumes: mesh =>
    [{ x: mesh.apart || 0, z: 0, hx: 1, hz: 1, minY: 0, maxY: 2 }] };
  up(t);
  t.air.update(0.1);
  assert.equal(t.air.units().length, 1, 'five metres off');
  craft.mesh.apart = 1;
  assert.ok(down(t));
});

test('a guest cannot bring down his copy by himself', () => {
  const host = load(), guest = load(true);
  up(host);
  guest.air.mirror(host.air.row());
  guest.air.update(1);
  guest.air.damage(1000);
  guest.air.update(1);
  assert.equal(guest.scene.size, 1);
});

test('touching the far end of its thin tail boom brings it down', () => {
  const t = load();
  const boom = { x: 0, z: 0, hx: 0.16, hz: 1.65, cos: 1, sin: 0, minY: 0, maxY: 2 };
  const nose = { x: 0.4, z: 1.5, hx: 0.4, hz: 0.2, cos: 1, sin: 0, minY: 0, maxY: 2 };
  const craft = { mesh: { position: { distanceTo: () => 6 } } };
  t.RC.flight.crafts = () => [craft];
  t.RC.aircraftHulls = { meshes: [], register() {},
    volumes: mesh => [mesh === craft.mesh ? nose : boom] };
  up(t);
  assert.ok(down(t));
});

test('the warhead\'s flash brings it down without a burst of its own', () => {
  const t = load();
  t.response.air = true;
  t.air.update(1);
  assert.ok(t.air.flash());
  for (let i = 0; i < 100 && t.scene.size; i++) t.air.update(0.1);
  assert.equal(t.scene.size, 0);
  assert.equal(t.blasts.length, 0);
});
