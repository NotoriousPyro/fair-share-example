/* node --test real-car/test/ — the jet flies by its own figures, the light
 * aeroplane as before, and the map's edge leaves it room over the ground. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function load() {
  const window = { matchMedia: () => ({ matches: true }), RC: { car: { groundHeight: () => 0 } } };
  ['flight-dynamics', 'flight'].forEach(name =>
    vm.runInNewContext(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), { window, RC: window.RC }));
  return window.RC.flight;
}
const jet = (x, z, yaw) => ({ kind: 'plane', yaw, speed: 84, grounded: false,
  mesh: { userData: { jet: true }, position: { x, y: 80, z } } });
const hands = { turn: 0, more: true, less: false, up: false, down: false };

test('a fast jet is warned before it reaches the edge, and turned home over the ground', () => {
  const flight = load(), c = jet(0, -590, 0);             /* not out yet, but heading out */
  flight.edge(c, hands, 0.05);
  assert.match(flight.warning(c), /turn back: 4 s/);
  c.mesh.position.z = -200;
  flight.edge(c, hands, 0.05);
  assert.strictEqual(flight.warning(c), '');
  /* hands off: fly it as flight.js does until it has been brought back */
  let roll = 0, far = 0, was = false;
  for (let t = 0; t < 60 && !(was && !c.guided); t += 0.05) {
    const k = flight.edge(c, hands, 0.05), p = c.mesh.position;
    was = was || !!c.guided;
    const want = -k.turn * 1.15;
    roll += Math.max(-0.13, Math.min(0.13, want - roll));
    c.yaw += 9.81 * Math.tan(roll) * 1.4 / Math.max(c.speed, 18) * 0.05;
    c.speed = Math.max(40, Math.min(84, c.speed + (k.less ? -6 : k.more ? 6 : 0) * 0.05));
    p.x -= Math.sin(c.yaw) * c.speed * 0.05;
    p.z -= Math.cos(c.yaw) * c.speed * 0.05;
    far = Math.max(far, Math.abs(p.x), Math.abs(p.z));
  }
  assert.ok(was && !c.guided, 'it came home');
  assert.ok(far < 1180, 'over the ground all the way: ' + far);
});

test('off its stand the jet is told to turn onto the runway, not to keep straight', () => {
  const flight = load(), c = jet(-99, 470, Math.PI);
  Object.assign(c, { grounded: true, speed: 12, power: 1, homeYaw: Math.PI, home: { x: -99, z: 455 } });
  assert.match(flight.hint(c), /Turn left onto the runway/);
  c.yaw = Math.PI / 2;                                    /* lined up */
  assert.match(flight.hint(c), /Keep straight/);
});
