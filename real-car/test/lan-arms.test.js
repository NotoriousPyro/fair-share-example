/* node --test real-car/test/ — a friend's shot is seen: where it went and what
 * it struck, once, and never as his own. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function load(role, id) {
  const sent = [], impacts = [], lines = [], handlers = {}, specs = {};
  const RC = {
    lan: { role, id, send: (type, d) => sent.push([type, d]),
      define: (type, spec) => { specs[type] = spec; }, on: (type, fn) => { handlers[type] = fn; } },
    player: { heldPistol: null, state: { mode: 'foot', pos: { x: 0, y: 0, z: 0 } } },
    lanWorld: { avatar: () => null },
    weapons: { impact: (at, normal, flesh, car) => impacts.push([Math.round(at.z), !!flesh, !!car]) },
    core: { scene: { add: o => lines.push(o) } },
    lanDriveBy: { init: () => {}, update: () => {}, shot: () => false, leave: () => {} }
  };
  const window = { RC };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/lan/arms.js', 'utf8'), { window, RC, THREE });
  RC.lanArms.init();
  return { RC, sent, impacts, lines, handlers, specs };
}

function pellet(z, tag) {
  return { origin: new THREE.Vector3(0, 1.4, 0), impact: { point: new THREE.Vector3(0, 1, z) },
    hit: tag && { tag } };
}

test('a shot reaches the others with each pellet and is drawn there, not at home', () => {
  const guest = load('guest', 2);
  guest.RC.lanArms.shot('shotgun', [pellet(10, { kind: 'car' }),
    pellet(20, { kind: 'person', root: { userData: { lanSeat: 3 } } }),
    pellet(30, { kind: 'person', root: { userData: {} } })]);
  const [type, data] = guest.sent[0];
  assert.strictEqual(type, 'shot');
  assert.ok(guest.specs.shot.relay && guest.specs.shot.valid(data), 'the host passes it on');

  guest.handlers.shot(data, 2);
  assert.strictEqual(guest.impacts.length, 0, 'his own he has drawn already');

  const other = load('guest', 3);
  other.handlers.shot(data, 2);
  /* the first is the glow at the muzzle: no figure to hold a gun here */
  assert.deepStrictEqual(other.impacts.slice(1), [[10, false, true], [20, true, false], [30, true, false]]);
  assert.strictEqual(other.lines.length, 3);

  const host = load('host', 1);
  host.handlers.shot(data, 2);
  assert.strictEqual(host.impacts.length, 3, 'the passer-by bled when the host judged it');
});

test('a rocket or grenade is sent to the others and flown there', () => {
  const guest = load('guest', 2);
  guest.RC.lanArms.thrown('grenade', { x: 1, y: 2, z: 3 }, { x: 0, y: 3.5, z: -15 });
  const [type, data] = guest.sent[0];
  assert.strictEqual(type, 'throw');
  assert.ok(guest.specs.throw.relay && guest.specs.throw.valid(data));
  const other = load('guest', 3), flown = [];
  other.RC.weapons.ghostThrow = (kind, from, speed, seat) => flown.push([kind, from.z, speed.z, seat]);
  other.handlers.throw(data, 2);
  assert.deepStrictEqual(flown, [['grenade', 3, -15, 2]]);
  guest.RC.weapons.ghostThrow = () => assert.fail('his own is flying already');
  guest.handlers.throw(data, 2);
});
