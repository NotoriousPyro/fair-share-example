/* node --test — a town vehicle stays as knocked about as it was when a friend
 * takes it: the condition is read off one car, put onto another, told when it
 * changes and heard only from whoever has the vehicle. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

/* the real car and wheel damage, with nothing round them */
function cars() {
  const RC = {
    data: { tuning: { car: {} }, physicsTuning: {} },
    tyreForces: { create: () => ({}) },
    core: { scene: new THREE.Scene() },
    player: { state: { mode: 'foot' } },
    carFirefx: { ignite: () => ({}), remove() {} }
  };
  const window = { RC, dispatchEvent() {} };
  const context = { window, RC, THREE, console, performance };
  vm.runInNewContext(read('js/models/wheel-damage.js'), context);
  vm.runInNewContext(read('js/car.js'), context);
  const van = () => {
    const mesh = new THREE.Group();
    mesh.userData.wheels = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => {
      const wheel = new THREE.Object3D();
      wheel.position.set(x * 0.8, 0.35, z * 1.4);
      mesh.add(wheel);
      return wheel;
    });
    RC.core.scene.add(mesh);
    return mesh;
  };
  return { RC, van };
}

test('health and tyres go from one car onto another, and repair clears them', () => {
  const { RC, van } = cars();
  const hurt = van(), copy = van(), health = RC.car.health;
  assert.strictEqual(health.condition(hurt), null, 'sound');
  health.damage(hurt, 40);
  RC.car.puncture(hurt, 2);
  const told = JSON.parse(JSON.stringify(health.condition(hurt)));
  assert.ok(health.isCondition(told));
  health.restore(copy, told);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(health.condition(copy))), told);
  assert.strictEqual(health.of(copy), health.of(hurt));
  assert.strictEqual(RC.models.wheelDamage.effects(copy).flatRear, 1, 'it drives on a flat');
  health.reset(copy);
  assert.strictEqual(health.condition(copy), null);
});

/* one machine: its town vehicles, and what it says on the wire */
function machine(role, netOf) {
  const on = {}, specs = {}, sent = [];
  const RC = {
    lan: { role, id: role === 'host' ? 1 : 2, send: (type, data, to) => sent.push([data, to]),
      define: (type, spec) => { specs[type] = spec; }, on: (type, fn) => { on[type] = fn; } },
    player: { state: { mode: 'foot' } },
    traffic: { vehicles: [] },
    car: { health: { condition: m => m.hurt || null, restore: (m, c) => { m.hurt = c; },
      isCondition: c => !!c.health } }
  };
  vm.runInNewContext(read('js/lan/vehicle-condition.js'), { window: { RC }, RC });
  RC.lanVehicleCondition.init();
  if (netOf) RC.lanVehicleCondition.netOf = netOf;
  const add = (net, hurt) => {
    const mesh = { parent: {}, userData: { net }, hurt: hurt || null };
    RC.traffic.vehicles.push({ mesh });
    return mesh;
  };
  return { RC, add, sent: () => JSON.parse(JSON.stringify(sent.splice(0))), look: () => RC.lanVehicleCondition.update(1),
    hear: (data, from) => on.wear(specs.wear.valid(data), from), join: seat => on.join(seat) };
}

test('the town tells a change once, and again to whoever joins later', () => {
  const town = machine('host', () => 0);
  const truck = town.add(7, { health: 60 });
  town.add(8);
  town.look();
  town.look();
  assert.deepStrictEqual(town.sent().map(s => s[0]), [[7, '{"health":60}']]);
  town.join(3);
  assert.deepStrictEqual(town.sent(), [[[7, '{"health":60}'], 3]]);
  truck.hurt = null;
  town.look();
  assert.deepStrictEqual(town.sent().map(s => s[0]), [[7, '']], 'mended');
});

test('a friend’s copy is put into the state told, and only its driver is heard', () => {
  const guest = machine('guest');
  const copy = guest.add(7);
  guest.hear([7, '{"health":60}'], 1);
  guest.look();
  assert.strictEqual(copy.hurt.health, 60);
  assert.deepStrictEqual(guest.sent(), [], 'a copy says nothing');

  const town = machine('host', seat => seat === 2 ? 7 : 0);
  town.hear([7, '{"health":20}'], 3);
  assert.deepStrictEqual(town.sent(), []);
  town.hear([7, '{"health":20}'], 2);
  assert.deepStrictEqual(town.sent().map(s => s[0]), [[7, '{"health":20}']]);
});

test('a badly dented vehicle still gets through a game hosted from a browser', async () => {
  const channels = [];
  const game = { setTimeout, clearTimeout, crypto, btoa, performance,
    RTCPeerConnection: class {
      createDataChannel() {
        const c = { readyState: 'open', bufferedAmount: 0, send() {} };
        channels.push(c);
        return c;
      }
      createOffer() { return Promise.resolve({}); }
      setLocalDescription() {
        this.localDescription = { type: 'offer', sdp: 'x' };
        this.iceGatheringState = 'complete';
        return Promise.resolve();
      }
      close() {}
    } };
  game.window = game;
  game.RC = { player: { state: {} }, car: { health: { isCondition: () => true } } };
  vm.createContext(game);
  loadScript.run(read('js/lan/session.js'), game);
  loadScript.run(read('js/lan/vehicle-condition.js'), game);
  const heard = [];
  game.RC.lan.define('chat', { valid: d => d });
  game.RC.lan.on('chat', d => heard.push('chat'));
  game.RC.lanVehicleCondition.init();
  game.RC.lanVehicleCondition.netOf = () => 7;
  game.RC.lan.on('wear', () => heard.push('wear'));
  await game.RC.lan.invite();
  channels[0].onopen();
  const skin = { folds: Array(32).fill([-0.812, 0.513, -2.103, -0.123, 0, 0.992, 52000]) };
  const say = (t, d) => channels[0].onmessage({ data: JSON.stringify({ t, d }) });
  say('wear', [7, JSON.stringify({ skin })]);
  say('chat', 'x'.repeat(700));
  assert.deepStrictEqual(heard, ['wear'], 'and nothing else may be that long');
  game.RC.lan.leave();
});
