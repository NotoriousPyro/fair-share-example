'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* One machine: the real melee.js rules and lan/foot-combat.js, with both
   players standing where the host has them. */
function machine(role, id, wire, town) {
  const types = {}, on = {};
  const game = { suffered: [], seen: [], Math };
  game.window = game;
  const sent = (t, d, to) => wire.push({ from: game, to, t, d: JSON.stringify(d) });
  const figure = { root: { visible: true, position: {}, rotation: { y: 0 } }, fight: {
    guard: () => {}, punch: () => (game.seen.push('punch'), true), kick: () => true,
    hit: () => game.seen.push('hit'), stop: () => {}
  } };
  game.RC = {
    lan: { role, id, capacity: 4, peers: [role === 'host' ? 2 : 1],
      define: (t, spec) => { types[t] = spec; },
      on: (t, fn) => { (on[t] = on[t] || []).push(fn); }, send: sent },
    lanMotion: { player: (n) => town.players[n] || null },
    lanWorld: { avatar: () => figure },
    car: { solidsNear: () => town.walls },
    player: { down: false, fallFrom: () => (game.seen.push('fall'), {}), state: { mode: 'foot' } },
    homes: { active: null },
    fightPoses: { MOVES: { punch: { windup: 0.12, strike: 0.09 }, kick: { windup: 0.22, strike: 0.11 } } }
  };
  vm.createContext(game);
  for (const name of ['melee', 'lan/foot-combat']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
  }
  const rules = game.RC.melee;
  game.RC.melee = { rules: rules.rules, inReach: rules.inReach, sound: () => {},
    player: { root: figure.root, poses: { reach: { punch: 0.8, kick: 1.0 } } },
    suffer: (d) => game.suffered.push(d) };
  game.RC.lanFoot.init();
  game.take = (t, d, from) => {
    const clean = types[t].valid(JSON.parse(d));
    assert.ok(clean !== null, 'refused ' + t + ' ' + d);
    (on[t] || []).forEach((fn) => fn(clean, from));
  };
  return game;
}

function pair() {
  /* the guest stands in front of the host, facing him */
  const town = { walls: [], players: {
    1: { x: 0, y: 0, z: 0, h: 0, m: 1 }, 2: { x: 0, y: 0, z: -0.9, h: Math.PI, m: 1 } } };
  const wire = [];
  const host = machine('host', 1, wire, town), guest = machine('guest', 2, wire, town);
  const run = (seconds) => {
    for (let t = 0; t < seconds; t += 0.05) {
      host.RC.lanFoot.update(0.05);
      while (wire.length) {
        const m = wire.shift();
        if (m.from === host) guest.take(m.t, m.d, 1); else host.take(m.t, m.d, 2);
      }
    }
  };
  return { town, host, guest, run };
}

test('a friend\'s punch lands once, and both see it', () => {
  const { host, guest, run } = pair();
  guest.RC.lanFoot.swung('punch');
  run(1);
  assert.strictEqual(host.suffered.length, 1);
  assert.ok(host.suffered[0].health < 100);
  assert.deepStrictEqual(host.seen, ['punch']);
  assert.deepStrictEqual(guest.seen, ['hit']);
  assert.strictEqual(guest.suffered.length, 0);
});

test('nothing lands out of reach, behind a wall or faster than a fist goes', () => {
  const far = pair();
  far.town.players[2].z = -2.5;
  far.guest.RC.lanFoot.swung('punch');
  far.run(1);
  assert.strictEqual(far.host.suffered.length, 0);

  const walled = pair();
  walled.town.walls.push({ x: 0, z: -0.45, cos: 1, sin: 0, hx: 2, hz: 0.1 });
  walled.guest.RC.lanFoot.swung('punch');
  walled.run(1);
  assert.strictEqual(walled.host.suffered.length, 0);

  const flood = pair();
  for (let i = 0; i < 20; i++) flood.guest.RC.lanFoot.swung('punch');
  flood.run(1);
  assert.strictEqual(flood.host.suffered.length, 1);
});

test('a raised guard takes most of it', () => {
  const { host, guest, run } = pair();
  host.RC.lanFoot.guard(true);
  run(0.5);
  guest.RC.lanFoot.swung('kick');
  run(1);
  assert.ok(host.suffered[0].health > 90, 'left ' + host.suffered[0].health);
});

test('blow after blow knocks him down, and he is left alone on the ground', () => {
  const { host, guest, run } = pair();
  let hits = 0;
  while (!host.suffered.some((d) => d.down) && hits++ < 30) {
    guest.RC.lanFoot.swung('kick');
    run(1);
  }
  const before = host.suffered.length;
  guest.RC.lanFoot.swung('kick');
  run(1);
  assert.strictEqual(host.suffered.length, before);
  assert.strictEqual(guest.seen.filter((s) => s === 'fall').length, 1);
  run(4);
  guest.RC.lanFoot.swung('kick');
  run(1);
  assert.strictEqual(host.suffered.length, before + 1);
});
