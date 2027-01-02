/* node --test real-car/test/*.test.js — aircraft in a LAN game: one pilot,
 * seats beside him, and one end of it for everyone aboard. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* one end of a game, with one helicopter at (0, 0) */
function game(role, id) {
  const on = {}, sent = [], feet = {};
  let time = 0, mode = 'foot', died = 0;
  const vec = () => ({ x: 0, y: 0, z: 0, clone() { return Object.assign(vec(), this); } });
  const craft = { door: { x: -1.6, z: 0 }, yaw: 0, speed: 0, grounded: true,
    mesh: { position: vec(), rotation: { x: 0, y: 0, z: 0 }, userData: {} } };
  const flight = { craft: null, crafts: () => [craft], watch() {}, look() {}, kick() { flight.craft = null; },
    pose(c, s) { Object.assign(c.mesh.position, { x: s.x, y: s.y, z: s.z }); c.grounded = s.grounded; },
    still() {}, stand(c) { c.burnt = c.remoteWreck = null; }, wreck(c) { c.burnt = c.remoteWreck = true; } };
  const player = { state: { get mode() { return mode; }, pos: vec() }, touch: () => false,
    ride() { mode = 'passenger'; }, unride(at) { mode = 'foot'; this.state.pos.x = at.x; this.state.pos.z = at.z; } };
  const RC = { player, flight, camera: {}, hud: { flash() {} },
    car: { groundHeight: () => 0 },
    app: { getState: () => 'play', die() { died++; } },
    lan: { role, id, on: (t, f) => { on[t] = f; }, define() {},
      send: (t, d, to) => sent.push([t, JSON.parse(JSON.stringify(d)), to]) },
    lanMotion: { player: i => feet[i], ride() {}, place() {} } };
  const context = { window: { RC }, RC, performance: { now: () => time } };
  for (const file of ['lan/vehicles.js', 'lan/aircraft-state.js', 'lan/aircraft.js']) {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'), context);
    Object.assign(RC, context.window.RC);
  }
  RC.lanAircraft.init();
  /* craft 0 at x, y metres */
  const row = (x, y, flags) => [0, x * 100, y * 100, 0, 0, 0, 0, 0, flags];
  return { RC, on, sent, feet, craft, player, row,
    move(from, x, y, flags) { time += 100; on.airmove(row(x, y, flags), from); },
    last: type => sent.filter(m => m[0] === type).pop(), died: () => died };
}

const PILOTED = 1, GROUNDED = 2, BURNT = 4;

test('the host gives a craft to one pilot who walked up to it, and checks his moves', () => {
  const g = game('host', 1);
  g.feet[2] = { x: 50, z: 0 };
  g.move(2, 0, 0, PILOTED | GROUNDED);
  assert.deepStrictEqual(g.last('airfix'), ['airfix', 0, 2], 'too far to board');
  g.feet[2] = { x: 2, z: 0 };
  g.feet[3] = { x: 2, z: 1 };
  g.move(2, 0, 0, PILOTED | GROUNDED);
  assert.strictEqual(g.craft.remote, 2);
  g.move(3, 0, 0, PILOTED | GROUNDED);
  assert.strictEqual(g.last('airfix')[2], 3, 'taken');
  const before = g.sent.filter(m => m[0] === 'air').length;
  g.move(2, 500, 40, PILOTED);
  assert.strictEqual(g.sent.filter(m => m[0] === 'air').length, before, 'no aircraft jumps 500 m');
  g.move(2, 5, 3, PILOTED);
  assert.strictEqual(g.last('air')[1][0], 2);
});

test('friends get the seats beside him, and get out only once it stands', () => {
  const g = game('host', 1);
  g.feet[2] = g.feet[3] = { x: -1.6, z: 0 };
  g.move(2, 0, 0, PILOTED | GROUNDED);
  g.on.airride([0, -160, 0], 3);
  assert.deepStrictEqual(g.last('aircrew')[1], [[3, 0]]);
  g.move(2, 0, 9, PILOTED);
  g.on.airride([-1, 0, 0], 3);
  assert.deepStrictEqual(g.last('aircrew')[1], [[3, 0]], 'not up in the air');
  g.move(2, 0, 0, GROUNDED);                              /* the pilot steps out */
  assert.deepStrictEqual(g.last('aircrew')[1], []);
});

test('a crash kills whoever rides along, once, and a lost pilot sets him down', () => {
  const g = game('guest', 3);
  g.on.air([2, ...g.row(0, 0, PILOTED | GROUNDED)], 1);
  g.on.aircrew([[3, 0]], 1);
  assert.strictEqual(g.player.state.mode, 'passenger');
  assert.strictEqual(g.RC.lanAircraft.dials({ gear: 1 }).aloft, true, 'no car gear on the dial');
  const said = [];
  g.RC.hud.flash = text => said.push(text);
  g.on.air([2, ...g.row(0, 30, PILOTED)], 1);
  assert.ok(!g.RC.lanAircraft.leave(), 'not up in the air');
  assert.deepStrictEqual(said, ['Wait until it has landed.']);
  g.on.air([2, ...g.row(30, 0, GROUNDED | BURNT)], 1);
  g.on.air([2, ...g.row(30, 0, GROUNDED | BURNT)], 1);
  assert.strictEqual(g.died(), 1);
  assert.ok(g.craft.burnt);

  g.on.air([2, ...g.row(0, 0, PILOTED | GROUNDED)], 1);
  g.on.aircrew([[3, 0]], 1);
  g.on.air([2, ...g.row(0, 40, PILOTED)], 1);
  g.player.state.pos.y = 40;
  g.on.leave(2);
  assert.strictEqual(g.player.state.mode, 'foot');
  assert.strictEqual(g.player.state.pos.y, 0);
  assert.ok(!g.craft.remote);
});

test('a fighter jet has one seat: a friend gets no ride in it', () => {
  const g = game('host', 1);
  g.craft.mesh.userData.jet = true;
  g.feet[2] = g.feet[3] = { x: -1.6, z: 0 };
  g.move(2, 0, 0, PILOTED | GROUNDED);
  g.on.airride([0, -160, 0], 3);
  assert.ok(!g.sent.some(m => m[0] === 'aircrew' && m[1].length));
});

test('a friend sees the jet as its pilot flies it: throttle, path and no false refusal', () => {
  const guest = game('guest', 3);
  guest.craft.kind = 'plane';
  guest.craft.yaw = 0;
  guest.craft.mesh.userData.jet = true;
  const seen = [];
  guest.RC.flight.pose = (c, s) => { seen.push(s); Object.assign(c.mesh.position, { x: s.x, y: s.y, z: s.z }); c.yaw = s.yaw; };
  /* in the air, 80 m/s to the north at six tenths of the throttle */
  guest.on.air([2, 0, 0, 5000, 0, 0, 0, 0, 8000, PILOTED + 8 * 6], 1);
  guest.RC.lanAircraft.update(0.05);
  assert.strictEqual(seen.pop().power, 0.6);
  guest.RC.lanAircraft.update(0.05);
  assert.ok(seen.pop().z < -2, 'it flies on between two rows');

  /* rows held up on the way arrive together: 10 m each, no time between */
  const g = game('host', 1);
  g.feet[2] = { x: 2, z: 0 };
  g.move(2, 0, 0, PILOTED | GROUNDED);
  g.on.airmove(g.row(0, 10, PILOTED), 2);
  g.on.airmove(g.row(0, 20, PILOTED), 2);
  assert.ok(!g.sent.some(m => m[0] === 'airfix'));
});

test('a new round does not leave the two ends with the craft in different places', () => {
  /* a friend: his own round stands it up; it goes back where it was left */
  const f = game('guest', 2), at = f.craft.mesh.position;
  f.on.air([1].concat(f.row(70, 0, GROUNDED)), 1);
  assert.strictEqual(at.x, 70);
  at.x = 0;
  f.RC.lanAircraft.update(0.01);
  assert.strictEqual(at.x, 70);

  /* the host's round is everybody's: he says that it is on its stand again */
  const h = game('host', 1);
  h.feet[2] = { x: 0, z: 0 };
  h.move(2, 0, 0, PILOTED | GROUNDED);
  h.move(2, 20, 0, PILOTED | GROUNDED);
  h.move(2, 20, 0, GROUNDED);
  h.craft.mesh.position.x = 0;
  h.RC.lanAircraft.update(0.01);
  assert.deepStrictEqual(h.last('air')[1].slice(0, 3), [1, 0, 0]);
  assert.strictEqual(h.craft.mesh.position.x, 0);
  /* and the friend takes that up */
  f.on.air(h.last('air')[1], 1);
  assert.strictEqual(at.x, 0);
});

test('in a city, a seat beyond four rides along, over the real session', () => {
  const vec = () => ({ x: 0, y: 0, z: 0, clone() { return Object.assign(vec(), this); } });
  const craft = { door: { x: -1.6, z: 0 }, yaw: 0, speed: 0, grounded: true,
    mesh: { position: vec(), rotation: { x: 0, y: 0, z: 0 }, userData: {} } };
  let socket, mode = 'foot';
  const context = { performance: { now: () => 0 }, crypto: require('node:crypto').webcrypto,
    setTimeout: () => 0, clearTimeout() {},
    WebSocket: function () { socket = this; this.readyState = 1; this.bufferedAmount = 0; this.send = () => {}; this.close = () => {}; } };
  context.window = context;
  vm.createContext(context);
  const load = file => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'), context);
  ['lan/session.js', 'lan/vehicles.js', 'lan/aircraft-state.js', 'lan/aircraft.js'].forEach(load);
  const RC = context.RC;
  Object.assign(RC, { camera: {}, hud: { flash() {} }, car: { groundHeight: () => 0 }, app: { getState: () => 'play' },
    flight: { crafts: () => [craft], watch() {}, still() {}, pose() {} },
    player: { state: { get mode() { return mode; }, pos: vec() }, touch: () => false, ride() { mode = 'passenger'; } } });
  RC.lanAircraft.init();
  RC.lan.enter('ws://city');
  socket.onopen();
  const say = (t, d) => socket.onmessage({ data: JSON.stringify(Object.assign({ t }, d)) });
  say('welcome', { id: 7, seed: 1, g: 1, capacity: 32 });
  say('air', { d: [33, 0, 0, 0, 0, 0, 0, 0, 0, 3] });
  assert.strictEqual(craft.remote, 33, 'the last seat of the city pilots');
  for (const crew of [[[7, 0], [7, 0]], [[34, 0]], [[1, 0]], [[7, 0], [8, 0], [9, 0], [10, 0]]]) {
    say('aircrew', { d: crew });
    assert.strictEqual(mode, 'foot', 'refused: ' + JSON.stringify(crew));
  }
  say('aircrew', { d: [[12, 0], [7, 0]] });
  assert.strictEqual(mode, 'passenger');
});

test('a browser room still has four seats, and other modules get their hooks', () => {
  const g = game('host', 1);
  const S = g.RC.lanAircraftState;
  assert.strictEqual(S.validAir([5, ...g.row(0, 0, PILOTED)]), null);
  assert.strictEqual(S.validCrew([[5, 0]]), null);
  g.RC.lanAircraft.hook('row', (next, i, piloted) => next(i, piloted).concat(42));
  const shown = [], replayed = [];
  g.RC.lanAircraft.hook('show', (next, by, r) => { shown.push(r.length); return next(by, r); });
  g.RC.lanAircraft.hook('replay', (next, id) => { next(id); replayed.push(id); });
  g.feet[2] = { x: 2, z: 0 };
  g.on.airmove(g.row(0, 0, PILOTED | GROUNDED).concat(42), 2);
  g.on.join(3);
  assert.deepStrictEqual(shown, [10]);
  assert.deepStrictEqual(replayed, [3]);
  assert.strictEqual(g.sent.filter(m => m[0] === 'air' && m[2] === 3).pop()[1][10], 42, 'the late joiner hears it all');
});
