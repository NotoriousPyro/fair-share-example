/* node --test real-car/test/ — the edge of the map in the air: a warning with
 * time to turn back, then the aircraft is turned home; nothing wrecks it. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function load() {
  const window = { RC: { car: { groundHeight: () => 0 } } };
  ['flight-dynamics', 'flight'].forEach(name =>
    vm.runInNewContext(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), { window, RC: window.RC }));
  return window.RC.flight;
}
const craft = (x, z, yaw, kind) => ({ kind: kind || 'plane', yaw, speed: 58, grounded: false,
  mesh: { position: { x, y: 80, z } } });
const hands = { turn: 0, more: true, less: false, up: false, down: false };

test('past the edge the pilot has ten seconds, and turning back in time ends it', () => {
  const flight = load(), c = craft(0, -710, 0);           /* heading north, out */
  assert.strictEqual(flight.edge(c, hands, 1), hands);
  assert.match(flight.warning(c), /turn back: 9 s/);
  flight.edge(c, hands, 5);
  assert.match(flight.warning(c), /turn back: 4 s/);
  c.mesh.position.z = -690;
  assert.strictEqual(flight.edge(c, hands, 1), hands);
  assert.strictEqual(flight.warning(c), '');
});

test('after the time, or far out, it is turned to the middle until well inside', () => {
  const flight = load();
  for (const [x, z, yaw] of [[0, -710, 0], [710, -710, -Math.PI / 4], [-710, 100, Math.PI / 2]]) {
    const c = craft(x, z, yaw);
    flight.edge(c, hands, 10.1);
    assert.match(flight.warning(c), /back to town/);
    /* fly it as flight.js does: the bank follows the stick, the heading the bank */
    let roll = 0, far = 0;
    for (let t = 0; t < 40 && c.guided !== false; t += 0.05) {
      const k = flight.edge(c, hands, 0.05), p = c.mesh.position;
      roll += Math.max(-0.055, Math.min(0.055, -k.turn * 0.75 - roll));
      c.yaw += 9.81 * Math.tan(roll) / c.speed * 0.05;
      c.speed += ((k.more ? 1 : 0) * 5 - (k.less ? 1 : 0) * 5) * 0.05;
      p.x -= Math.sin(c.yaw) * c.speed * 0.05;
      p.z -= Math.cos(c.yaw) * c.speed * 0.05;
      far = Math.max(far, Math.abs(p.x), Math.abs(p.z));
    }
    assert.strictEqual(c.guided, false, 'it comes home from ' + x + ',' + z);
    assert.ok(far < 1150, 'over the ground all the way: ' + far);
  }
  const gone = craft(0, -960, 0, 'heli');
  assert.ok(flight.edge(gone, hands, 0.05) !== hands && gone.guided);
});

test('an aircraft landed past the edge is left where it is', () => {
  const flight = load();
  for (const kind of ['plane', 'heli']) {
    const c = craft(760, 0, 0, kind);
    flight.edge(c, hands, 11);
    assert.ok(c.guided);
    c.grounded = true;
    assert.strictEqual(flight.edge(c, hands, 20), hands);
    assert.strictEqual(flight.warning(c), '');
  }
});
