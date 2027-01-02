/* node --test real-car/test/ — the drivable spares the host puts down. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function mesh(name) {
  return { name: name, userData: {}, visible: true, parent: null,
    position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    rotation: { y: 0 } };
}

function game(role, id) {
  const sent = [], on = {}, specs = {}, solids = [], craftList = [], forgot = [];
  const scene = { add(m) { m.parent = scene; }, remove(m) { m.parent = null; } };
  const RC = {
    lan: { role: role || null, id: id || 0, peers: [],
      send: (t, d, to) => sent.push([t, d, to]),
      define() {}, on: (t, fn) => { (on[t] = on[t] || []).push(fn); } },
    lanMotion: { player: () => null },
    lanVehicles: { meshes() {}, forget: d => forgot.push(d) },
    player: { state: { mode: 'foot', heading: 0, pos: { x: 0, z: 0 } }, props: [],
      floor: () => 0, walk(from, to) {},
      retire(v) {
        const i = RC.player.props.indexOf(v.prop);
        if (i >= 0) RC.player.props.splice(i, 1);
        if (v.mesh.parent) v.mesh.parent.remove(v.mesh);
      } },
    car: { state: { pos: { x: 50, z: 50 } }, mesh: { visible: false }, solidsNear: () => solids },
    traffic: { build: (type, colour) => { const m = mesh('sedan'); m.userData.colour = colour; return m; },
      vehicles: [], wrecks: [] },
    models: { motorbike: { vehicle: () => mesh('motorbike') },
      helicopter: { create: () => mesh('helicopter') } },
    flight: { crafts: () => craftList,
      add: (kind, m) => {
        const c = { kind: kind, mesh: m,
          home: { x: m.position.x, y: m.position.y, z: m.position.z } };
        craftList.push(c);
        return c;
      } },
    hostSpawn: { register: (k, spec) => { specs[k] = spec; } },
    core: { scene: scene },
    homes: null, hospitalFloors: null, hospital: null, armyBunker: null, parkedGround: null
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/host-spawn-vehicles.js', 'utf8'),
    { window: { RC }, RC, performance: { now: () => 0 } });
  RC.hostSpawnVehicles.init();
  const fire = (t, a, b) => (on[t] || []).forEach(fn => fn(a, b));
  return { RC, sent, specs, solids, craftList, forgot, fire,
    spawn: (key, at, h) => specs[key].spawn(at, h === undefined ? 0 : h) };
}

test('a spare sedan stands ahead, enterable, counted and kept clear of', () => {
  const g = game(null);
  const spec = g.specs['spare-sedan'];
  assert.ok(g.spawn('spare-sedan', { x: 0, z: -5 }));
  assert.strictEqual(g.RC.player.props.length, 1, 'one standing car');
  const p = g.RC.player.props[0];
  assert.strictEqual(p.kind, 'traffic', 'left-like, so the cleanup takes it');
  assert.strictEqual(p.entry, null, 'nobody owns it');
  assert.ok(p.mesh.position.z <= -5, 'ahead of him: ' + p.mesh.position.z);
  assert.strictEqual(g.RC.hostSpawnVehicles.list().length, 1);
  assert.strictEqual(spec.count(), 1);
  assert.ok(spec.occupied(0, -5, 0.65), 'pickups keep off it');
  assert.ok(!spec.occupied(40, 40, 0.65));
  assert.strictEqual(g.sent.length, 0, 'no LAN, no word');
});

test('indoor and blocked places are refused; a farther clear spot is tried', () => {
  const g = game(null);
  g.RC.homes = { active: true };
  assert.strictEqual(g.spawn('spare-sedan', { x: 0, z: -5 }), false, 'indoors');
  assert.strictEqual(g.RC.player.props.length, 0);
  g.RC.homes = null;
  g.solids.push({ x: 0, z: -5, cos: 1, sin: 0, hx: 2, hz: 1.2, maxY: 7 });
  assert.ok(g.spawn('spare-sedan', { x: 0, z: -5 }), 'steps out past the wall');
  assert.ok(g.RC.player.props[0].mesh.position.z < -7,
    'clear of it: ' + g.RC.player.props[0].mesh.position.z);
  const walled = game(null);
  walled.solids.push({ x: 0, z: -8, cos: 1, sin: 0, hx: 30, hz: 30, maxY: 7 });
  assert.strictEqual(walled.spawn('spare-sedan', { x: 0, z: -5 }), false, 'nowhere fits');
  assert.strictEqual(walled.RC.player.props.length, 0);
});

test('the host\'s word puts a spare down for a friend and takes it back', () => {
  const host = game('host', 1);
  assert.ok(host.spawn('spare-bike', { x: 0, z: -4 }));
  const said = host.sent.filter(m => m[0] === 'spare');
  assert.strictEqual(said.length, 1);
  const row = said[0][1];
  const guest = game('guest', 2);
  guest.fire('spare', row, 2);
  assert.strictEqual(guest.RC.player.props.length, 0, 'a friend\'s word is nobody\'s');
  guest.fire('spare', row, 1);
  assert.strictEqual(guest.RC.player.props.length, 1);
  assert.strictEqual(guest.RC.hostSpawnVehicles.list()[0].id, row[0], 'same session id');
  guest.fire('sparegone', [row[0]], 1);
  assert.strictEqual(guest.RC.player.props.length, 0);
  assert.strictEqual(guest.RC.hostSpawnVehicles.list().length, 0);
});

test('a friend at the wheel: our own stands aside, and again where he got out', () => {
  const g = game('host', 1);
  assert.ok(g.spawn('spare-sedan', { x: 0, z: -5 }));
  const mesh = g.RC.player.props[0].mesh;
  const net = 100000 + g.RC.hostSpawnVehicles.list()[0].id;
  const row = driven => [0, 3, 0, 0, -500, 0, driven ? 1 : 0, net, 0, 0, 0, 0, 0];
  g.fire('car', row(true), 2);
  assert.strictEqual(g.RC.player.props.length, 0, 'ours steps aside');
  assert.strictEqual(mesh.visible, false);
  const out = row(false);
  out[2] = 200; out[4] = -700;                    /* he got out at (2, -7) */
  g.fire('car', out, 2);
  assert.strictEqual(g.RC.player.props.length, 1, 'ours stands again');
  assert.strictEqual(mesh.visible, true);
  assert.ok(Math.abs(mesh.position.x - 2) < 1e-9 && Math.abs(mesh.position.z + 7) < 1e-9,
    'where he left it: ' + mesh.position.x + ',' + mesh.position.z);
  assert.deepStrictEqual(g.forgot, [2], 'the copy is forgotten');
});

test('the unattended cleanup takes it here, and the host says so', () => {
  const g = game('host', 1);
  assert.ok(g.spawn('spare-sedan', { x: 0, z: -5 }));
  const mesh = g.RC.player.props[0].mesh;
  g.RC.player.props.length = 0;                   /* vehicle-respawn.js retired it */
  mesh.parent = null;
  g.RC.hostSpawnVehicles.update(0.1);
  assert.strictEqual(g.RC.hostSpawnVehicles.list().length, 0);
  assert.ok(g.sent.some(m => m[0] === 'sparegone'), 'the friends hear it');
});

test('a spare helicopter joins the flight list, within the LAN craft limit', () => {
  const g = game('host', 1);
  assert.ok(g.spawn('spare-heli', { x: 0, z: -9 }));
  assert.strictEqual(g.craftList.length, 1);
  assert.strictEqual(g.craftList[0].kind, 'heli');
  assert.deepStrictEqual(g.craftList[0].home, { x: 0, y: 0, z: -9 }, 'home is its own spot');
  assert.strictEqual(g.RC.player.props.length, 0, 'no car prop for an aircraft');
  assert.strictEqual(g.RC.hostSpawnVehicles.list()[0].kind, 'heli');
  const full = game('host', 1);
  for (let i = 0; i < 8; i++) full.craftList.push({});
  assert.strictEqual(full.spawn('spare-heli', { x: 0, z: -9 }), false, 'no LAN number left');
  assert.strictEqual(full.craftList.length, 8);
});

test('a spare helicopter taken away leaves no door ring behind', () => {
  const g = game('guest', 2);
  g.fire('spare', [1, 2, 0, 0, 0, -900, 0], 1);
  const ring = mesh('ring');
  g.RC.core.scene.add(ring);
  g.craftList[0].ring = ring;                      /* flight.js ringFor */
  g.fire('sparegone', [1], 1);
  assert.strictEqual(g.craftList.length, 0);
  assert.strictEqual(ring.parent, null);
});
