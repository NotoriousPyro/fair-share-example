const test = require('node:test');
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
  return { air: RC.airPursuit, response, mesh, scene, blasts };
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
