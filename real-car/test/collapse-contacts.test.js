/* node --test — in a LAN game one browser decides what falling rubble breaks,
 * and the others break only what it says. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* a browser: seat `id`, with its own copy of one house of one bay */
function browser(lan) {
  const context = { console };
  context.window = context.self = context;
  vm.createContext(context);
  for (const file of ['js/vendor/three.min.js', 'js/models/fall-load.js', 'js/lan/collapse-contacts.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  const { THREE, RC } = context;
  const walls = [['x0', -2, -2, -2, 2], ['x1', 2, -2, 2, 2], ['z0', -2, -2, 2, -2], ['z1', -2, 2, 2, 2]]
    .map(([, ax, az, bx, bz]) => ({ level: 0, ax, az, bx, bz, taken: 0, holds: 200000 }));
  const bay = { i: 0, j: 0, x0: -2, x1: 2, z0: -2, z1: 2, top: 2, upper: [{}],
    walls: { x0: walls[0], x1: walls[1], z0: walls[2], z1: walls[3] } };
  const f = { body: new THREE.Group(), rise: 3, storey: 3, bays: [bay], grid: { '0,0': bay },
    walls, columns: [] };
  const sent = [];
  RC.lan = lan;
  RC.buildingRegistry = { idOf: () => 7, find: () => f.body };
  RC.buildingDamage = { bodyOf: b => b, told: (body, change) => change(f) };
  RC.lanState = { share: (kind, d) => sent.push(d) };
  const land = energy => RC.models.fallLoad.floor(f, new THREE.Vector3(0, 3, 0), energy, new Set(),
    () => true, false);
  return { RC, f, bay, sent, land };
}

const taken = b => b.f.walls.map(w => w.taken);

test('the host decides and says it; a guest breaks only what it is told', () => {
  const host = browser({ role: 'host', id: 1, peers: [2] });
  const guest = browser({ role: 'guest', id: 2, peers: [1] });
  assert.strictEqual(guest.land(500000), false, 'its own rubble breaks no floor');
  assert.strictEqual(guest.bay.smashed, undefined);
  assert.strictEqual(host.land(500000), true);
  assert.strictEqual(guest.sent.length, 0);
  host.sent.forEach(d => guest.RC.lanCollapse.hear(d));
  assert.strictEqual(guest.bay.smashed, 1, 'the same floor gives way');
});

test('small blows are gathered, and both browsers end with the same wear', () => {
  const host = browser({ role: 'host', id: 1, peers: [2] });
  const guest = browser({ role: 'guest', id: 2, peers: [1] });
  for (let i = 0; i < 20; i++) host.land(9000);          /* 2250 J a wall each */
  assert.ok(host.sent.length > 0 && host.sent.length <= 8, 'not one a touch: ' + host.sent.length);
  host.sent.forEach(d => guest.RC.lanCollapse.hear(d));
  assert.deepStrictEqual(taken(guest), taken(host));
  assert.ok(taken(host)[0] > 0);
});

test('in a dedicated city the lowest seat says it, and breaks it when it comes back', () => {
  const lead = browser({ role: 'guest', dedicated: true, id: 2, peers: [3] });
  const other = browser({ role: 'guest', dedicated: true, id: 3, peers: [2] });
  other.land(500000);
  assert.strictEqual(other.sent.length, 0);
  assert.strictEqual(lead.land(500000), false, 'not before the city has it in order');
  assert.strictEqual(lead.sent.length, 1);
  [lead, other].forEach(b => b.RC.lanCollapse.hear(lead.sent[0]));
  assert.strictEqual(lead.bay.smashed, 1);
  assert.strictEqual(other.bay.smashed, 1);
});

test('alone, a blow is taken at once', () => {
  const alone = browser(undefined);
  assert.strictEqual(alone.land(500000), true);
  assert.strictEqual(alone.sent.length, 0);
});

test('the list takes only sound contacts, and forgets them when the building is mended', () => {
  const context = { console, RC: {} };
  context.window = context.self = context;
  vm.createContext(context);
  for (const file of ['js/lan/structural-hits.js', 'js/lan/state.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  const { RC } = context;
  assert.ok(RC.lanState.blow('contact', [7, 2, 0, 1]));
  assert.ok(!RC.lanState.blow('contact', [7, 9, 0, 1]), 'no such effect');
  assert.ok(!RC.lanState.blow('contact', [7, 0, 0, -5]), 'wear is never taken back');
  const log = [['contact', [7, 2, 0, 1]], ['contact', [8, 2, 0, 1]]];
  RC.lanStructural.forget(log, 7, {});
  assert.deepStrictEqual(log.map(op => op[0]), ['skip', 'contact']);
});
