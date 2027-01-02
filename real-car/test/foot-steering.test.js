/* node --test real-car/test/ — a held direction walks straight while the
 * camera stands aside by itself. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(__dirname + '/../js/player.js', 'utf8');
const basis = vm.runInNewContext('var steered = null; (' +
  source.match(/function walkBasis\(off, camLook, heading\) \{[\s\S]*?\n  \}/)[0] + ')', {});

test('ahead is what the screen shows when pressed, and does not drift after', () => {
  assert.strictEqual(basis(0, { moveYaw: 1, swing: 0.5 }, 9), 1.5, 'the view stands aside');
  assert.strictEqual(basis(0, { moveYaw: 1, swing: -0.8 }, 9), 1.5, 'it swings on: same walk');
  assert.strictEqual(basis(0, { moveYaw: 1.2, swing: -0.8 }, 9), 1.7, 'turned by hand');
  assert.strictEqual(basis(Math.PI / 2, { moveYaw: 1, swing: -0.8 }, 9), 1 - 0.8, 'a new direction');
});
