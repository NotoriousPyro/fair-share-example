/* node --test real-car/test/*.test.js — what the weapon wheel points at and
 * what it says about each thing. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function wheel(carried, found) {
  const window = {};
  const RC = window.RC = { weapons: { ammoState: () => ({ mag: 7, reserve: 24 }),
    carried: k => carried[k] || 0, found: k => !!found[k] } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/weapon-wheel.js', 'utf8'), { window, RC });
  return window.RC.weaponWheel;
}

test('the mouse points clockwise from the top, and the middle at nothing', () => {
  const w = wheel({}, {});
  assert.deepStrictEqual([w.sector(0, -90, 5), w.sector(90, -30, 5), w.sector(55, 75, 5),
    w.sector(-90, -30, 5), w.sector(10, 10, 5)], [0, 1, 2, 4, -1]);
});

test('never found and used up are told apart', () => {
  const w = wheel({ grenade: 2 }, { grenade: true, tnt: true });
  assert.strictEqual(w.describe('grenade').note, '2 left');
  assert.match(w.describe('tnt').note, /^Empty/);
  assert.match(w.describe('launcher').note, /^Not found/);
  assert.ok(!w.describe('tnt').owned && !w.describe('launcher').owned);
});
