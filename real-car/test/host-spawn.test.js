/* node --test real-car/test/ — what the host puts down from Settings. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function game(role, id) {
  const sent = [], on = {}, rounds = { pistol: 0 }, solids = [];
  const mesh = () => ({ position: { set() {} }, traverse() {}, parent: null });
  const RC = {
    lan: { role, id: id || 0, peers: [], send: (t, d, to) => sent.push([t, d, to]),
      define() {}, on: (t, fn) => { on[t] = fn; } },
    lanMotion: { player: () => RC.friend },
    player: { state: { mode: 'foot', heading: 0, pos: { x: 0, z: 0 } }, props: [],
      floor: () => 0, walk() {} },
    car: { state: { pos: { x: 50, z: 50 } }, solidsNear: () => solids },
    weapons: { ammoRoom: () => 10, addAmmo: (k, n) => { rounds[k] += n; return n; } },
    ammoCaches: { model: mesh, KINDS: { pistol: { count: 18 } } },
    core: {}
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/host-spawn.js', 'utf8'),
    { window: { RC }, RC, performance });
  RC.hostSpawn.init();
  const scene = { add(m) { m.parent = { remove: x => { x.parent = null; } }; } };
  return { RC, sent, on, rounds, solids, step: () => RC.hostSpawn.update(0.1, scene),
    spawn: () => RC.hostSpawn.spawn('pistol-ammo') };
}

test('it lands in front of him, and is taken once', () => {
  const g = game(null);
  assert.ok(g.spawn().ok);
  const t = g.RC.hostSpawn.list()[0];
  assert.ok(t.z < -1.5 && Math.abs(t.x) < 0.1, 'ahead, north');
  g.step();
  assert.strictEqual(g.rounds.pistol, 0, 'out of reach');
  g.RC.player.state.pos = { x: t.x, z: t.z };
  g.step();
  g.step();
  assert.strictEqual(g.rounds.pistol, 18);
  assert.strictEqual(g.RC.hostSpawn.list().length, 0);
});

test('no room says so', () => {
  const g = game(null);
  g.solids.push({ x: 0, z: 0, cos: 1, sin: 0, hx: 9, hz: 9 });
  assert.match(g.spawn().reason, /No room/);
});

test('a friend cannot make one, and takes the host\'s exactly once', () => {
  const guest = game('guest', 2);
  assert.match(guest.spawn().reason, /host/);
  assert.strictEqual(guest.sent.length, 0);

  const host = game('host', 1);
  host.on.spawn([7, 'pistol-ammo', 1, 0, 1], 2);
  assert.strictEqual(host.RC.hostSpawn.list().length, 0, 'a friend\'s is ignored');
  host.spawn();
  const t = host.RC.hostSpawn.list()[0];
  host.RC.friend = { x: t.x, z: t.z };
  host.on.spawntake(t.id, 2);
  host.on.spawntake(t.id, 2);
  const gone = host.sent.filter(m => m[0] === 'spawngone');
  assert.strictEqual(gone.length, 1);

  guest.on.spawn([t.id, 'pistol-ammo', t.x, 0, t.z], 1);
  guest.on.spawngone(gone[0][1], 1);
  guest.on.spawngone(gone[0][1], 1);
  assert.strictEqual(guest.rounds.pistol, 18);

  /* one who comes back is told only of what still lies there */
  host.spawn();
  host.sent.length = 0;
  host.on.join(2);
  assert.deepStrictEqual(host.sent.map(m => m[1][0]), [t.id + 1]);
});

test('indoors the house round him is not in the way, and he stays upstairs', () => {
  const g = game(null);
  g.solids.push({ x: 0, z: 0, cos: 1, sin: 0, hx: 5, hz: 4 });
  let storey = 1;
  g.RC.homes = { active: {}, aside(tryStep) { const was = storey; tryStep(); storey = was; } };
  g.RC.player.walk = () => { storey = 0; };    /* as a tried step may */
  assert.ok(g.spawn().ok);
  assert.strictEqual(storey, 1);
});

test('not from the air', () => {
  const g = game(null);
  g.RC.flight = { active: () => true };
  assert.match(g.spawn().reason, /aircraft/);
});
