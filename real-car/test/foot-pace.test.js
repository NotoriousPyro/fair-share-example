/* node --test real-car/test/ — on foot he walks, and runs with Shift held. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(__dirname + '/../js/player.js', 'utf8');
const footSpeed = vm.runInNewContext('(' +
  source.match(/function footSpeed\(keys, stick\) \{[\s\S]*?\n  \}/)[0] + ')', { WALK_SPEED: 2, RUN_SPEED: 6.5 });

test('either Shift runs, and letting go walks again', () => {
  assert.strictEqual(footSpeed({}, null), 2);
  assert.strictEqual(footSpeed({ ShiftLeft: true }, null), 6.5);
  assert.strictEqual(footSpeed({ ShiftRight: true }, null), 6.5);
  assert.strictEqual(footSpeed({ ShiftLeft: false }, null), 2);
});

test('the phone stick walks when pushed gently and runs when pushed right out', () => {
  assert.strictEqual(footSpeed({}, { len: 0.4 }), 2);
  assert.strictEqual(footSpeed({}, { len: 1 }), 6.5);
  assert.strictEqual(footSpeed({ ShiftLeft: true }, { len: 0.4 }), 6.5);   /* the Run button */
});
