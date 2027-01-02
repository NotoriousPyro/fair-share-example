/* node --test real-car/test/ — the view circles a car and comes back behind. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const window = {};
new Function('window', 'var RC; with (window) {}' +
  require('node:fs').readFileSync(__dirname + '/../js/car-orbit.js', 'utf8')
    .replace('window.RC = window.RC || {};', 'var RC = window.RC = window.RC || {};'))(window);
const orbit = window.RC.carOrbit;

test('the mouse goes round the car twice without a stop', () => {
  let yaw = 0, travelled = 0;
  for (let i = 0; i < 126; i++) {
    const next = orbit.turn(yaw, 0.1);
    travelled += Math.atan2(Math.sin(next - yaw), Math.cos(next - yaw));
    yaw = next;
    assert.ok(Math.abs(yaw) <= Math.PI + 1e-9);
  }
  assert.ok(Math.abs(travelled - 12.6) < 1e-6);
});

test('it stays where it was left, then goes back the short way', () => {
  const left = orbit.turn(3, 0.5);          /* past the nose: the other side */
  assert.ok(left < 0);
  assert.strictEqual(orbit.settle(left, 1000, 0.1), left);
  let yaw = left;
  for (let i = 0; i < 100 && yaw; i++) {
    const next = orbit.settle(yaw, orbit.WAIT, 0.05);
    assert.ok(next > yaw && next <= 0, 'no swing round or past');
    yaw = next;
  }
  assert.strictEqual(yaw, 0);
});
