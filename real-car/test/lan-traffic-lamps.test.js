/* node --test — a guest's traffic shows the indicator, brake lamps and wheel
 * angle that the host's cars show. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const source = name => fs.readFileSync(path.join(__dirname, '../js', name), 'utf8');

/* one end of a LAN game's town rows, around real population.js */
function end(role, traffic, send) {
  const on = {}, specs = {};
  const RC = {
    lan: { id: role === 'host' ? 1 : 2, role, peers: [2], send,
      define: (type, spec) => { specs[type] = spec; }, on: (type, fn) => { on[type] = fn; } },
    lanMotion: { player: () => ({ x: 0, z: 0 }) },
    traffic,
    police: { roadblocks: [], state: {}, wantedOf: () => 0, mood: () => '', response: () => ({}),
      mirrorRoadblocks() {} },
    pedestrians: { walking: () => [], mirror() {} },
    policeRadar: { share: () => [], remote() {} },
    airPursuit: { row: () => [], rotor: () => null },
    wantedLevels: { clamp: v => v },
    models: { trafficIndicators: { side: v => v.signal ? v.signal.side : null } }
  };
  vm.runInNewContext(source('lan/population.js'), { window: { RC }, RC, THREE, performance, console });
  RC.lanPopulation.init();
  return { RC, take: d => on.town(specs.town.valid(d), 1) };
}

/* the guest's real traffic.js, with no scene and a car of four bare wheels */
function guestTraffic(code = source('traffic.js')) {
  const lamp = { emissive: {}, emissiveIntensity: 1, userData: {}, dispose() {} };
  const mesh = new THREE.Group();
  const tail = new THREE.Mesh(new THREE.BufferGeometry(), lamp);
  tail.name = 'taillight-left';
  const wheels = [0, 1, 2, 3].map(i => {
    const w = new THREE.Group();
    w.userData = { radius: 0.33, front: i < 2 };
    mesh.add(w);
    return w;
  });
  mesh.add(tail);
  mesh.userData.wheels = wheels;
  const RC = { data: { tuning: {} }, models: { wheelDamage: { visual() {} },
    vehicles: { sedan: () => mesh } } };
  vm.runInNewContext(code, { window: { RC }, RC, THREE, console });
  return { traffic: RC.traffic, lamp, wheels, mesh };
}

test('the guest is shown the host car braking, signalling and steering', () => {
  const car = { type: 'sedan', mesh: new THREE.Group(), braking: true, signal: { side: 'right' },
    steerVis: -0.4 };
  const seen = guestTraffic();
  const guest = end('guest', seen.traffic);
  const host = end('host', { vehicles: [car], wrecks: [] },
    (type, data) => { if (type === 'town') guest.take(data); });
  const frames = () => {
    host.RC.lanPopulation.update(0.2);
    for (let i = 0; i < 60; i++) guest.RC.lanPopulation.update(1 / 60);
  };
  const shown = [];
  guest.RC.traffic = Object.assign({}, seen.traffic, { mirror(rows, dt) {
    shown.push(rows[0]);
    seen.traffic.mirror(rows, dt);
  } });
  frames();
  assert.strictEqual(shown[0].signal, 'right');
  assert.strictEqual(seen.lamp.emissiveIntensity, 3, 'brake lamps lit, standing or not');
  assert.ok(Math.abs(seen.wheels[0].rotation.y + 0.4) < 0.01, 'front wheel turned');
  assert.strictEqual(seen.wheels[2].rotation.y, 0);
  car.braking = false;
  car.signal = null;
  car.steerVis = 0;
  shown.length = 0;
  frames();
  assert.strictEqual(shown[0].signal, null);
  assert.strictEqual(seen.lamp.emissiveIntensity, 1);
  assert.ok(Math.abs(seen.wheels[0].rotation.y) < 0.01);
});

test('a host car sent to guests still turns its own front wheels', () => {
  const host = guestTraffic(source('traffic.js').replace('gapBehind: gapBehind,',
    'spinWheels: spinWheels, gapBehind: gapBehind,'));
  /* netId() in population.js has numbered it */
  const car = { net: 7, mesh: host.mesh, speed: 5, fx: 0, fz: -1 };
  for (let i = 0; i < 30; i++) {
    const h = i * 0.02;
    Object.assign(car, { fx: -Math.sin(h), fz: -Math.cos(h) });
    host.traffic.spinWheels(car, 1 / 60);
  }
  assert.ok(host.wheels[0].rotation.y > 0.05, String(host.wheels[0].rotation.y));
});
