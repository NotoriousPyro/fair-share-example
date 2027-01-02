/* node --test real-car/test/*.test.js — in a LAN game only the host clears a
 * guest's stars, and only when its police did not see him drive in. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function machine(role) {
  const context = { THREE };
  context.window = context;
  vm.createContext(context);
  ['data/pois.js', 'garage-sighting.js', 'lan/respray.js'].forEach(f =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
  const RC = context.RC, on = {}, sent = [], valid = {};
  RC.lan = { role, peers: role === 'host' ? [2, 3] : [], dedicated: false,
    define: (type, d) => { valid[type] = d.valid; }, on: (type, fn) => { on[type] = fn; },
    send: (type, data, to) => sent.push([type, data, to]) };
  RC.car = { mesh: {}, state: { pos: new THREE.Vector3() } };
  RC.player = { state: { mode: 'foot', pos: new THREE.Vector3() } };
  return { RC, sent, on, valid };
}

function game() {
  const t = machine('host'), RC = t.RC, bay = RC.data.pois.garage.building;
  const stars = { 1: 0, 2: 3, 3: 2 };
  let x = -12;
  t.stars = stars;
  t.inView = () => false;
  RC.police = { wantedOf: s => stars[s], watches: p => t.inView(p.x - bay.x),
    pardon: s => { stars[s] = 0; } };
  RC.lanMotion = { player: () => ({ x: 0, y: 0, z: 0 }) };
  /* seat 2 drives, seat 3 is wanted somewhere else */
  RC.lanVehicles = { driven: s => s === 2 ? { car: '2:5:0', colour: 0, own: true,
    pos: { x: bay.x + x, y: 0, z: bay.z - 2.9 } } : null };
  RC.lanRespray.init();
  t.drive = to => {
    while (Math.abs(to - x) > 1e-6) {
      x += Math.max(-0.3, Math.min(0.3, to - x));
      RC.garageSighting.update(0.05);
    }
  };
  t.paint = n => t.on.respray(n, 2);
  return t;
}

test('a guest unseen loses his stars; a wanted friend keeps his', () => {
  const t = game();
  t.drive(0);
  assert.strictEqual(JSON.stringify(t.sent.pop()), JSON.stringify(['garage', 1, 2]));
  t.paint(0);
  assert.strictEqual(t.stars[2], 3, 'the red it has already is no new colour');
  t.paint(1);
  assert.strictEqual(JSON.stringify(t.stars), '{"1":0,"2":0,"3":2}');
  assert.strictEqual(JSON.stringify(t.sent.slice(-2)), JSON.stringify([['resprayed', [1, 0], 2], ['garage', 3, 2]]));
});

test('a guest seen going in keeps them, and asking from outside does nothing', () => {
  const t = game();
  t.paint(1);
  assert.strictEqual(t.stars[2], 3);
  t.inView = dx => dx < -4;
  t.drive(0);
  assert.strictEqual(JSON.stringify(t.sent.pop()), JSON.stringify(['garage', 2, 2]));
  t.paint(1);
  assert.strictEqual(t.stars[2], 3);
  assert.strictEqual(JSON.stringify(t.sent.pop()), JSON.stringify(['resprayed', [0, 1], 2]));
});

test('a guest clears nothing himself: he asks, and shows what the host told', () => {
  const t = machine('guest'), RC = t.RC;
  RC.police = { pardon: () => assert.fail('not his to do') };
  RC.garagePaint = { SWATCHES: [{ colour: 1 }, { colour: 2 }], refresh() {} };
  RC.player.state = { mode: 'driving' };
  RC.lanRespray.init();
  t.on.garage(2, 1);
  assert.strictEqual(RC.garageSighting.visit().witnessed, true);
  assert.strictEqual(RC.garageSighting.visit().car, RC.car.mesh);
  assert.strictEqual(RC.garageSighting.respray(1, 2), null);
  assert.strictEqual(JSON.stringify(t.sent), JSON.stringify([['respray', 1, undefined]]));
});
