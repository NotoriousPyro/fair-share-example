/* node --test real-car/test/ — the host judges a friend's gun: it wounds whom
 * the pellet meets, never through a wall, and no faster than the gun fires. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function load() {
  const at = { 1: { x: 0, y: 0, z: 0, m: 1 }, 2: { x: 0, y: 0, z: 10, m: 1 } };
  const sent = [], knocked = [], handlers = {}, hits = [];
  let wall = false;
  const RC = {
    lan: { role: 'host', id: 1, peers: [2], send: (type, d, to) => sent.push([type, d, to]),
      define() {}, on: (type, fn) => { handlers[type] = fn; } },
    lanMotion: { player: seat => at[seat] },
    pedestrians: { walking: () => [{ x: 4, z: 10, root: { position: { y: 0 } } }] },
    traffic: { vehicles: [], wrecks: [] },
    lanWounds: { hit: (seat, from, at, power) => hits.push([seat, power]), out: () => false },
    extraWeapons: { GUNS: { rifle: { interval: 1400, mag: 5, reload: 2.6, damage: 45, range: 600, pellets: 1 } } },
    weapons: { knock: root => knocked.push(root), heard() {}, wounded() {} },
    blast: { clear: () => !wall },
    app: { getState: () => 'play' }
  };
  const window = { RC };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/lan/combat.js', 'utf8'), { window, RC });
  RC.lanCombat.init();
  return { RC, sent, knocked, handlers, hits, at, wall: v => { wall = v; },
    wounds: () => sent.filter(m => m[0] === 'wound') };
}

const eye = { x: 0, y: 1.4, z: 0 };
const ahead = [{ x: 0, y: 0, z: 1 }];

test('a friend in the line of fire loses health, one behind a wall does not', () => {
  const g = load();
  g.RC.lanCombat.judge(1, 'pistol', eye, ahead);
  assert.deepStrictEqual(g.hits, [[2, 1]]);
  g.wall(true);
  g.RC.lanCombat.update(1);
  g.RC.lanCombat.judge(1, 'pistol', eye, ahead);
  assert.strictEqual(g.hits.length, 1);
});

test('the host holds a gun to its rate, its magazine and the place its owner is', () => {
  const g = load();
  const shoot = () => g.RC.lanCombat.judge(2, 'rifle', { x: 0, y: 1.4, z: 10 }, [{ x: 1, y: 0, z: 0 }]);
  assert.ok(shoot());
  assert.strictEqual(g.knocked.length, 1, 'a passer-by falls on the host');
  assert.ok(!shoot(), 'not twice at once');
  for (let i = 0; i < 4; i++) { g.RC.lanCombat.update(1.5); assert.ok(shoot()); }
  g.RC.lanCombat.update(1.5);
  assert.ok(!shoot(), 'five rounds, then he must reload');
  g.RC.lanCombat.update(2.7);
  assert.ok(shoot());
  g.RC.lanCombat.update(3);
  assert.ok(!g.RC.lanCombat.judge(2, 'rifle', { x: 50, y: 1, z: 10 }, ahead), 'he is not there');
});

test('an explosion reaches friends once, and not the one who set it off', () => {
  const g = load();
  g.RC.lanCombat.blasted({ x: 0, y: 1, z: 13 }, 9, 0, 9, 0);
  assert.strictEqual(g.wounds().length, 1);
  g.RC.lanCombat.blasted({ x: 0, y: 1, z: 13 }, 9, 0, 9, 2);
  assert.strictEqual(g.wounds().length, 1);
});

test('a dead friend takes no more, until he is back', () => {
  const g = load();
  g.RC.lanWorld = { avatar: () => null };
  g.handlers.died(1, 2);
  g.RC.lanCombat.judge(1, 'pistol', eye, ahead);
  assert.strictEqual(g.hits.length, 0);
  assert.ok(!g.RC.lanCombat.judge(2, 'pistol', { x: 0, y: 1.4, z: 10 }, ahead), 'nor fires');
  g.handlers.died(0, 2);
  g.RC.lanCombat.update(1);
  g.RC.lanCombat.judge(1, 'pistol', eye, ahead);
  assert.strictEqual(g.hits.length, 1);
});

test('a friend at the wheel: a shot and a blast damage the car, on the machine that drives it', () => {
  const g = load();
  const mesh = { position: { x: 0, y: 0, z: 10 }, rotation: { y: 0 }, userData: {} };
  g.at[2].m = 0;
  g.RC.lanVehicles = { occupied: () => [{ driver: 2, mesh }], carOf: () => null };
  g.RC.lanCombat.judge(1, 'pistol', { x: 0, y: 1, z: 0 }, ahead);
  g.RC.lanCombat.blasted({ x: 0, y: 0.8, z: 13 }, 9, 0, 9, 0, 90);
  assert.deepStrictEqual(g.sent.filter(m => m[0] === 'dent').map(m => [m[1], m[2]]), [[12, 2], [60, 2]]);
});

test('no two LAN modules give different messages the same new name', () => {
  const dir = __dirname + '/../js/lan/', seen = {};
  fs.readdirSync(dir).forEach(file => {
    for (const m of fs.readFileSync(dir + file, 'utf8').matchAll(/\.define\('([a-z]+)'/g)) {
      (seen[m[1]] = seen[m[1]] || []).push(file);
    }
  });
  assert.deepStrictEqual(Object.keys(seen).filter(k => seen[k].length > 1), []);
});

test('a friend\'s shots count against the police helicopter, and a miss does not', () => {
  const g = load();
  let taken = 0;
  const craft = { position: { x: 30, y: 20, z: 10 }, rotation: { y: 0 },
    userData: { size: { x: 2.2, z: 8.6, height: 3.1 } } };
  g.RC.airPursuit = { craft, damage: n => { taken += n; } };
  const from = { x: 0, y: 1.4, z: 10 };
  const long = Math.hypot(30, 20);
  g.RC.lanCombat.judge(2, 'rifle', from, [{ x: -30 / long, y: 20 / long, z: 0 }]);
  assert.strictEqual(taken, 0, 'the other way');
  g.RC.lanCombat.update(1.5);
  g.RC.lanCombat.judge(2, 'rifle', from, [{ x: 30 / long, y: 20 / long, z: 0 }]);
  assert.strictEqual(taken, 45);
});

test('a tank shell wounds the friend it strikes, and dents the car a friend drives', () => {
  const g = load(), dir = { x: 0, z: 1 };
  const mesh = { userData: {} };
  g.RC.lanVehicles = { occupied: () => [{ driver: 2, mesh }] };
  assert.ok(g.RC.lanCombat.shelled({ userData: {}, parent: { userData: { lanSeat: 2 } } }, 140, dir));
  assert.strictEqual(g.wounds()[0][2], 2);
  assert.ok(g.RC.lanCombat.shelled({ userData: {}, parent: mesh }, 140, dir));
  assert.deepStrictEqual(g.sent.filter(m => m[0] === 'dent'), [['dent', 140, 2]]);
  assert.ok(!g.RC.lanCombat.shelled({ userData: {} }, 140, dir));
});

test('a friend\'s shot reaches the officer who is arresting the host', () => {
  const g = load();
  const figure = { position: { x: -5, y: 0, z: 10 } };
  g.RC.arrest = { figure: { root: figure } };
  g.RC.lanCombat.judge(2, 'rifle', { x: 0, y: 1.4, z: 10 }, [{ x: -1, y: 0, z: 0 }]);
  assert.strictEqual(g.knocked[0], figure);
});

/* one pellet as weapons.js hands it over, stopped `far` m along by `object` */
function pellet(from, dir, far, object) {
  return { origin: from, dir, impact: object && { object,
    point: { distanceTo: () => far } } };
}

/* a guest's machine fires, and the host is given what it sent */
function guestFires(g, from, shot) {
  const checks = {}, wire = [];
  const guest = load();
  guest.RC.lan.role = 'guest';
  guest.RC.lan.id = 2;
  guest.RC.lan.send = (type, d) => wire.push([type, d]);
  guest.RC.lanCombat.fired('pistol', [shot]);
  g.RC.lan.define = (type, spec) => { checks[type] = spec.valid; };
  g.RC.lanCombat.init();
  assert.ok(checks.gun(wire[0][1]));
  g.handlers.gun(wire[0][1], 2);
}

test('a guest\'s shot ends at the cover it struck, but not at what moves', () => {
  const from = { x: 0, y: 1.4, z: 10 }, back = { x: 0, y: 0, z: -1 };
  const fence = { userData: {} };
  const covered = load();
  guestFires(covered, from, pellet(from, back, 4, fence));
  assert.strictEqual(covered.hits.length, 0, 'the friend behind the fence is safe');
  const open = load();
  guestFires(open, from, pellet(from, back, 12, fence));
  assert.deepStrictEqual(open.hits, [[1, 1]], 'cover behind them saves nobody');
  const moving = load();
  guestFires(moving, from, pellet(from, back, 4, { userData: { lanGhost: 1 } }));
  assert.deepStrictEqual(moving.hits, [[1, 1]]);
});

test('a guest fires from a fast car that the host has heard of a little late', () => {
  const g = load();
  const mesh = { position: { x: 0, y: 0, z: 10 }, rotation: { y: 0 }, userData: {} };
  g.at[2].m = 0;
  g.RC.lanVehicles = { occupied: () => [{ driver: 2, mesh, vx: 0, vz: -50 }], carOf: () => null };
  assert.ok(g.RC.lanCombat.judge(2, 'pistol', { x: 0, y: 1.4, z: -2 }, ahead));
  g.RC.lanCombat.update(1);
  assert.ok(!g.RC.lanCombat.judge(2, 'pistol', { x: 0, y: 1.4, z: -40 }, ahead));
});

test('a friend\'s shot fells an officer on foot', () => {
  const g = load();
  const officer = { root: { position: { x: 0, y: 0, z: 6 } } };
  g.RC.police = { footOfficers: [officer] };
  g.RC.lanCombat.judge(2, 'pistol', { x: 0, y: 1.4, z: 10 }, [{ x: 0, y: 0, z: -1 }]);
  assert.deepStrictEqual(g.knocked, [officer.root]);
});
