/* node --test real-car/test/*.test.js — a jet's wreck in a LAN game: friends
 * see it where its pilot's machine left it, also one who joins afterwards. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game(role, id) {
  const on = {}, sent = [], listeners = {};
  const vec = () => ({ x: 0, y: 0, z: 0, clone() { return Object.assign(vec(), this); },
    set(x, y, z) { Object.assign(this, { x, y, z }); } });
  const craft = { door: { x: -1.6, z: 0 }, yaw: 0, speed: 0, kind: 'plane',
    mesh: { position: vec(), rotation: vec(), userData: { jet: true } } };
  const flight = { craft: null, crafts: () => [craft], watch() {}, look() {}, kick() {},
    pose(c, s) { c.mesh.position.set(s.x, s.y, s.z); }, still() {},
    stand(c) { c.burnt = c.remoteWreck = null; }, wreck(c) { c.burnt = c.remoteWreck = true; } };
  const hospital = { name: 'hospital' };
  let holes = 0, falls = 0, moving = true, mode = 'foot';
  const RC = { flight, camera: {}, hud: { flash() {} }, car: { groundHeight: () => 0 },
    player: { state: { get mode() { return mode; }, pos: vec() } }, app: { getState: () => 'play' },
    jetWreck: { update() { falls++; }, active: () => moving },
    buildingDamage: { covers: () => true, bodyOf: () => hospital, breaches: () => Array(holes) },
    lan: { role, id, on: (t, f) => { (on[t] = on[t] || []).push(f); }, define() {},
      send: (t, d, to) => sent.push([t, JSON.parse(JSON.stringify(d)), to]) },
    lanMotion: { player: () => ({ x: 0, z: 0 }), ride() {}, place() {} } };
  const window = { RC, addEventListener: (t, f) => { listeners[t] = f; } };
  const context = vm.createContext({ window, RC, performance: { now: () => 0 } });
  for (const file of ['lan/vehicles.js', 'lan/aircraft-state.js', 'lan/aircraft.js', 'lan/jet-wreck.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'), context);
  }
  RC.lanAircraft.init();
  return { RC, craft, sent, flight,
    emit(t, d, from) { (on[t] || []).forEach(f => f(d, from)); },
    of: type => sent.filter(m => m[0] === type),
    open() { holes++; }, rest() { moving = false; }, falls: () => falls,
    /* he is flying it, and flies into the hospital */
    crash() {
      flight.craft = craft;
      RC.lanAircraft.update(0.1);
      craft.struck = { solid: { obj: hospital } };
      listeners['rc:vehicle-destroyed']({ detail: { mesh: craft.mesh } });
      flight.craft = null;
      craft.burnt = true;
    } };
}

const PILOTED = 1, BURNT = 4;

test('the pilot says where the wreck falls until it rests, once', () => {
  const g = game('guest', 2);
  g.crash();
  g.craft.mesh.position.set(1, 12, 3);
  g.RC.lanAircraft.update(0.1);
  g.rest();
  g.craft.mesh.position.set(1, 8, 2);
  g.RC.lanAircraft.update(0.1);
  g.RC.lanAircraft.update(0.1);
  assert.deepStrictEqual(g.of('jetwreckmove').map(m => [m[1][2], m[1][7]]), [[1200, 1], [800, 3]]);
});

test('a guest\'s wreck waits at the wall until the host has opened it', () => {
  const g = game('guest', 2);
  g.crash();
  g.RC.jetWreck.update(0.05);
  assert.strictEqual(g.falls(), 0);
  g.open();
  g.RC.jetWreck.update(0.05);
  assert.strictEqual(g.falls(), 1);
});

test('the host shows a guest\'s wreck, passes it on and tells one who joins late', () => {
  const g = game('host', 1), at = [0, 100, 800, 200, 0, 0, 0, 3];
  g.emit('airmove', [0, 0, 0, 0, 0, 0, 0, 0, PILOTED], 2);
  g.emit('airmove', [0, 0, 1200, 0, 0, 0, 0, 0, BURNT], 2);
  g.emit('jetwreckmove', [0, 9900, 0, 0, 0, 0, 0, 3], 3);
  assert.strictEqual(g.of('jetwreck').length, 0, 'only its pilot says where it is');
  g.emit('jetwreckmove', at, 2);
  assert.strictEqual(g.craft.mesh.position.y, 8);
  g.sent.length = 0;
  g.emit('join', 3);
  const told = g.sent.filter(m => m[0] === 'air' || m[0] === 'jetwreck');
  assert.deepStrictEqual(told.map(m => m[0]), ['air', 'jetwreck']);
  assert.deepStrictEqual(told[1], ['jetwreck', at, 3]);
  /* back on its stand: nothing left to tell */
  g.flight.stand(g.craft);
  g.RC.lanAircraft.retired(0);
  g.sent.length = 0;
  g.emit('join', 3);
  assert.strictEqual(g.of('jetwreck').length, 0);
});

test('a friend who hears the wreck before the burnt row puts it there then', () => {
  const g = game('guest', 3);
  g.emit('jetwreck', [0, 100, 800, 200, 0, 0, 0, 3], 1);
  assert.strictEqual(g.craft.mesh.position.y, 0, 'still flying, as far as it knows');
  g.emit('air', [2, 0, 0, 1200, 0, 0, 0, 0, 0, BURNT], 1);
  assert.strictEqual(g.craft.mesh.position.y, 8);
  g.emit('air', [2, 0, 0, 5000, 0, 0, 0, 0, 0, PILOTED], 1);
  assert.ok(g.craft.burnt, 'a late flight row does not mend it');
  assert.strictEqual(g.craft.mesh.position.y, 8);
});
