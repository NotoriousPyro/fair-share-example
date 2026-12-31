'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

/* One machine: the real lan/state.js over a town of two houses that only
   writes down what is done to it. */
function machine(role, id, wire) {
  const types = {}, on = {};
  const done = [];
  const house = (name, x) => ({ name, getWorldPosition: (v) => Object.assign(v, { x, y: 0, z: 0 }) });
  const houses = [house('home', 20), house('home', 10)];
  const game = { done, houses, held: false, time: 0, taken: [0, 0] };
  game.window = game;
  game.THREE = { Vector3: class { constructor(x, y, z) { Object.assign(this, { x, y, z }); } } };
  game.RC = {
    core: { scene: { updateMatrixWorld() {}, traverse: (fn) => houses.forEach(fn) } },
    lan: {
      role, id, peers: [],
      define: (t, spec) => { types[t] = spec; },
      on: (t, fn) => { (on[t] = on[t] || []).push(fn); },
      send: (t, d, to) => wire.push({ from: game, to, t, d: JSON.stringify(d) })
    },
    buildingDamage: {
      covers: () => true,
      clear: () => { done.length = 0; },
      blast: (p, r) => done.push('blast ' + p.x + ' ' + r),
      hit: (o, c, speed) => done.push('hit ' + o.name + ' ' + houses.indexOf(o) + ' ' + speed),
      porch: () => done.push('porch'),
      post: (h, i) => { done.push('post ' + i); return 5; },
      rotor: () => done.push('rotor')
    },
    save: { hold: () => { game.held = true; }, release: () => { game.held = false; }, held: () => game.held },
    daycycle: { time: () => game.time, setTime: (t) => { game.time = t; } },
    weapons: { spots: () => game.taken, takeSpots: (l) => l.forEach((v, i) => { if (v) game.taken[i] = v; }) }
  };
  vm.createContext(game);
  vm.runInContext(fs.readFileSync(__dirname + '/../js/lan/state.js', 'utf8'), game);
  game.RC.lanState.init();
  game.emit = (t, a, b) => (on[t] || []).forEach((fn) => fn(a, b));
  game.take = (t, d, from) => {
    const clean = types[t].valid(JSON.parse(d));
    assert.ok(clean !== null, 'refused ' + t + ' ' + d);
    game.emit(t, clean, from);
  };
  return game;
}

function pair() {
  const wire = [];
  const host = machine('host', 1, wire), guest = machine('guest', 2, wire);
  const run = (seconds = 1) => {
    for (let t = 0; t < seconds; t += 0.05) {
      host.RC.lanState.update(0.05);
      guest.RC.lanState.update(0.05);
      while (wire.length) {
        const m = wire.shift();
        if (m.from === host) guest.take(m.t, m.d, 1); else host.take(m.t, m.d, 2);
      }
    }
  };
  const join = () => { host.RC.lan.peers = [2]; guest.emit('welcome'); host.emit('join', 2); };
  return { wire, host, guest, run, join };
}

const wall = { x: 1, z: 2, nx: 0, nz: 1 };

test('a friend who joins after the damage gets all of it, in order', () => {
  const { host, guest, run, join } = pair();
  const d = host.RC.buildingDamage;
  d.blast({ x: 7, y: 1, z: 0 }, 9, 320000);
  for (let i = 0; i < 12; i++) d.hit(host.houses[0], wall, 10 + i);
  d.post(host.houses[1], 1, 500, wall);
  d.hit(host.houses[0], wall, 1);                      /* a scrape is not news */
  guest.RC.buildingDamage.clear();
  join();
  run();
  assert.deepStrictEqual(guest.done, host.done.slice(0, -1));
  d.blast({ x: 8, y: 1, z: 0 }, 7, 100);
  run();
  assert.strictEqual(guest.done.at(-1), 'blast 8 7');
});

test('a friend\'s own blow happens once, where the host has it', () => {
  const { host, guest, run, join } = pair();
  join();
  run();
  guest.RC.buildingDamage.hit(guest.houses[1], wall, 15);
  assert.deepStrictEqual(guest.done, [], 'not before the host has it');
  run();
  assert.deepStrictEqual(host.done, ['hit home 1 15']);
  assert.deepStrictEqual(guest.done, host.done);
});

test('starting over and a lost message both end with the same town', () => {
  const { wire, host, guest, run, join } = pair();
  join();
  for (let i = 0; i < 6; i++) host.RC.buildingDamage.hit(host.houses[0], wall, 10 + i);
  host.RC.lanState.update(0.05);
  wire.splice(wire.findIndex((m) => m.t === 'op') + 1, 1);
  run();
  assert.deepStrictEqual(guest.done, host.done, 'after one was lost');
  guest.RC.buildingDamage.clear();
  run();
  assert.deepStrictEqual(guest.done, host.done, 'after the friend started over');
  host.RC.buildingDamage.clear();
  host.RC.buildingDamage.porch(host.houses[0], wall, 9);
  run();
  assert.deepStrictEqual(guest.done, ['porch'], 'after the host started over');
});

test('time and taken weapons are shared; leaving gives back his own game', () => {
  const { host, guest, run, join } = pair();
  join();
  assert.strictEqual(guest.held, true, 'nothing is saved as a guest');
  host.time = 123;
  guest.taken = [0, 60];
  run(3);
  assert.strictEqual(guest.time, 123);
  assert.deepStrictEqual(host.taken, [0, 60]);
  host.RC.buildingDamage.porch(host.houses[0], wall, 9);
  run();
  guest.emit('end');
  assert.strictEqual(guest.held, false);
  assert.deepStrictEqual(guest.done, []);
});
