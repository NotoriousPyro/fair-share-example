/* node --test real-car/test/ — friends see a taken tank, and the host says
 * what a blast does to its armour, also to one who comes later. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const source = fs.readFileSync(__dirname + '/../js/lan/tank-hits.js', 'utf8');
const games = {};

function tank() {
  const t = { health: 100, group: new THREE.Group(), turret: new THREE.Group(), barrel: new THREE.Group(),
    state: { pos: new THREE.Vector3(), heading: 0 }, bounds: { halfWidth: 2, halfLength: 4 },
    update() { t.group.position.copy(t.state.pos); }, dispose() { t.group.parent.remove(t.group); } };
  t.group.userData.plate = amount => { t.health -= amount; return amount; };
  return t;
}

/* one machine; what it sends arrives at once */
function game(id) {
  const on = {}, RC = {};
  const deliver = (to, type, d, from) => {
    const g = games[to];
    if (!g || g.types[type].valid(d) === null) return;
    /* the host passes on what is meant for everybody */
    if (to === 1 && g.types[type].relay) Object.keys(games).map(Number)
      .filter(seat => seat !== 1 && seat !== from).forEach(seat => deliver(seat, type, d, from));
    if (g.on[type]) g.on[type](JSON.parse(JSON.stringify(d)), from);
  };
  const g = games[id] = { RC, on, types: {}, scene: new THREE.Group(), emit: (type, who) => on[type](who) };
  Object.assign(RC, {
    lan: { id, role: id === 1 ? 'host' : 'guest', define: (t, s) => { g.types[t] = s; },
      on: (t, fn) => { on[t] = fn; },
      get peers() { return Object.keys(games).map(Number).filter(seat => seat !== id); },
      send: (type, d, to) => Object.keys(games).map(Number)
        .filter(seat => seat !== id && (!to || to === seat) && (id === 1 || seat === 1))
        .forEach(seat => deliver(seat, type, d, id)) },
    tankDrive: { tank: null, active: () => false },
    models: { armyTank: { create: tank } },
    core: { scene: g.scene },
    car: { groundHeight: () => 0, addDynamicStatic() {}, removeDynamicStatic() {},
      health: { reset() {}, damage: (root, amount, chain, at, blast, from) => root.userData.plate(amount, at, blast, from) } }
  });
  vm.runInNewContext(source, { RC, THREE });
  RC.lanTanks.init();
  return g;
}

test('a guest\'s tank is seen, and its armour is the host\'s to hurt', () => {
  const host = game(1), guest = game(2);
  const mine = guest.RC.tankDrive.tank = tank();
  mine.state.pos.set(10, 0, 20);
  mine.turret.rotation.y = 1;
  guest.RC.lanTanks.update(0.2);
  const ghost = host.RC.lanTanks.tanks()[0];
  assert.deepStrictEqual([ghost.state.pos.x, ghost.state.pos.z, ghost.turret.rotation.y], [10, 20, 1]);

  const at = new THREE.Vector3(10, 1, 22);
  mine.group.userData.plate(30, at, true, at);
  assert.deepStrictEqual([ghost.health, mine.health], [70, 70], 'decided once, by the host');

  const late = game(3);
  host.emit('join', 3);
  guest.RC.lanTanks.update(0.2);
  assert.strictEqual(late.RC.lanTanks.tanks()[0].health, 70);

  guest.RC.tankDrive.tank = null;
  guest.RC.lanTanks.update(0.2);
  assert.strictEqual(host.RC.lanTanks.tanks().length, 0);
});

test('a second tank is shown with its own damage, also what it had before', () => {
  Object.keys(games).forEach(seat => delete games[seat]);
  const host = game(1), guest = game(2), other = game(3);
  guest.RC.tankDrive.tank = tank();
  guest.RC.lanTanks.update(0.2);
  guest.RC.tankDrive.tank.group.userData.plate(40, new THREE.Vector3(), true);
  const next = tank();
  next.health = 80;
  next.hits = [[200, 0, 100, 200, 0, 100, 200]];
  guest.RC.tankDrive.tank = next;
  guest.RC.lanTanks.update(0.2);
  assert.deepStrictEqual([host, other].map(g => g.RC.lanTanks.tanks()[0].health), [80, 80]);
  assert.strictEqual(next.health, 80, 'not counted again for its owner');
});
