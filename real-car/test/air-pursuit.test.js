const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

function load() {
  const scene = new Set(), blasts = [];
  const mesh = {
    rotation: { set() {}, y: 0 },
    position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } },
    userData: { rotorDamage: { failed: false }, update() {}, stopSound() {} }
  };
  const response = { air: false, lastSeen: { x: 0, z: 0 } };
  const RC = {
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
