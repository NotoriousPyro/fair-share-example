/* node --test real-car/test/ — gunshot wounds in a LAN game: rolled once on
 * the host, copied by everybody, kept for who comes back. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* a host and friends, each with the real wound rules; messages arrive at once */
function game() {
  const seats = {};
  let rolls = 0;
  function machine(id) {
    const handlers = {}, shots = [];
    const walker = { net: id === 1 ? undefined : 7, root: { userData: {} } };
    const RC = {
      lan: { role: id === 1 ? 'host' : 'guest', id, peers: [], define() {},
        on: (type, fn) => { (handlers[type] = handlers[type] || []).push(fn); },
        send: (type, d, to) => {
          const targets = id !== 1 ? [1] : to ? [to] : RC.lan.peers.slice();
          targets.forEach(t => seats[t] && seats[t].emit(type, JSON.parse(JSON.stringify(d)), id));
        } },
      lanNames: { of: seat => 'Ann' + (seat > 2 ? '' : seat) },
      lanPopulation: { netId: () => 7 },
      pedestrians: { walking: () => [walker] },
      lanWorld: { avatar: () => ({ root: { userData: {} }, fall: null }) },
      player: { state: {}, body: { figure: {} } },
      satnavHealth: { value: 100, hurt(n) { if (n > 0) this.value -= n; } },
      weapons: {
        woundSpot: () => ({ part: 'leg', side: 'L', direct: 1, dir: { x: 0, z: 1 } }),
        shot: (wound, outcome) => {
          const st = RC.player.state.wounds || (RC.player.state.wounds = RC.wounds.create());
          RC.wounds.add(st, wound, outcome);
          RC.satnavHealth.hurt(wound.harm);
          shots.push(wound);
        }
      }
    };
    const window = { RC };
    const THREE = { Vector3: function (x, y, z) { this.x = x; this.y = y; this.z = z; } };
    const context = vm.createContext({ window, RC, Math, THREE });
    ['wounds.js', 'lan/wounds.js'].forEach(f =>
      loadScript.run(fs.readFileSync(__dirname + '/../js/' + f, 'utf8'), context));
    const resolve = RC.wounds.resolve;
    RC.wounds.resolve = (state, hit) => { rolls++; return resolve(state, hit, () => 0.99); };
    RC.lanWounds.init();
    return seats[id] = { RC, walker, shots,
      emit: (type, d, from) => (handlers[type] || []).forEach(fn => fn(d, from)) };
  }
  const host = machine(1);
  const join = id => {
    const g = machine(id);
    host.RC.lan.peers.push(id);
    host.emit('join', id);
    return g;
  };
  return { host, join, seats, rolls: () => rolls,
    step: dt => Object.keys(seats).forEach(id => seats[id].RC.lanWounds.update(dt)) };
}

const at = { x: 0, y: 1, z: 5 };

test('a friend is hit: one roll on the host, the same wound for him', () => {
  const g = game(), friend = g.join(2);
  g.host.RC.lanWounds.hit(2, { x: 0, y: 1, z: 0 }, at, 1);
  g.step(0.1);
  assert.strictEqual(g.rolls(), 1);
  assert.strictEqual(friend.shots.length, 1);
  assert.strictEqual(friend.shots[0].part, 'leg');
  assert.strictEqual(friend.RC.player.state.wounds.outcome, 'wounded');
});

test('the others show the bleeding the wounded one has, also while his stands still', () => {
  const g = game(), friend = g.join(2);
  g.host.RC.lanWounds.hit(2, { x: 0, y: 1, z: 0 }, at, 1);
  g.step(0.1);
  const seen = () => g.host.RC.lanWounds.out(2);
  for (let i = 0; i < 100; i++) g.step(1);       /* paused: his own does not run */
  assert.strictEqual(seen(), false);
  friend.RC.wounds.advance(friend.RC.player.state.wounds, 40);
  friend.RC.wounds.advance(friend.RC.player.state.wounds, 40);
  g.step(0.1);
  assert.strictEqual(friend.RC.player.state.wounds.outcome, 'wounded', 'one leg wound runs dry');
  assert.strictEqual(g.rolls(), 1);
});

test('who joins later sees the wounded of the town, without a roll of his own', () => {
  const g = game(), person = g.host.walker.root.userData;
  person.wounds = g.host.RC.wounds.create();
  g.host.RC.wounds.resolve(person.wounds, { part: 'arm', side: 'R' });
  g.host.RC.wounds.advance(person.wounds, 5);
  g.host.RC.lan.peers.length = 0;
  g.step(0.1);
  const friend = g.join(2);
  g.step(0.1);
  const seen = friend.walker.root.userData.wounds;
  assert.strictEqual(seen.wounds[0].part, 'arm');
  assert.ok(Math.abs(seen.bleed - person.wounds.bleed) < 0.01, seen.bleed + ' ' + person.wounds.bleed);
  assert.strictEqual(g.rolls(), 1);
});

test('a friend who lost the connection gets his wounds and health back', () => {
  const g = game(), first = g.join(3);
  g.host.RC.lanWounds.hit(3, { x: 0, y: 1, z: 0 }, at, 1);
  g.step(0.1);
  const health = first.RC.satnavHealth.value;
  g.host.RC.lan.peers.length = 0;
  delete g.seats[3];
  g.host.emit('leave', 3);
  const back = g.join(3);
  g.step(2);
  assert.strictEqual(back.RC.player.state.wounds.wounds[0].part, 'leg');
  assert.strictEqual(back.RC.satnavHealth.value, Math.round(health));
});

test('a guard a friend shoots stands, on the host, where the friend saw him', () => {
  const g = game(), friend = g.join(2), struck = [];
  const guard = (x, z, turn) => ({ n: 1, m: { root: { userData: {}, position: { x, y: 0, z }, rotation: { y: turn } } } });
  const there = guard(-440, 430, 0.5), here = guard(-400, 400, 0);
  friend.RC.armyBunker = { guards: [there] };
  g.host.RC.armyBunker = { guards: [here] };
  g.host.RC.weapons.strikeAt = root => struck.push(root);
  assert.ok(friend.RC.lanWounds.guard(there.m.root, at, {}, 1));
  assert.deepStrictEqual([here.m.root.position.x, here.m.root.position.z, here.m.root.rotation.y], [-440, 430, 0.5]);
  assert.deepStrictEqual(struck, [here.m.root]);
});
