/* node --test real-car/test/ — on foot he walks, and runs with Shift held. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(__dirname + '/../js/player.js', 'utf8');
/* Read the real constants out of the module, so a change of pace fails
   here instead of passing against injected numbers. */
const walk = +source.match(/var WALK_SPEED = ([\d.]+)/)[1];
const run = +source.match(/var RUN_SPEED = ([\d.]+)/)[1];
const footSpeed = vm.runInNewContext('(' +
  source.match(/function footSpeed\(keys, stick\) \{[\s\S]*?\n  \}/)[0] + ')',
  { WALK_SPEED: walk, RUN_SPEED: run });

test('the pace bands are the ruling 2.0 m/s walk and 6.5 m/s sprint', () => {
  assert.strictEqual(walk, 2.0);
  assert.strictEqual(run, 6.5);
});

test('either Shift runs, and letting go walks again', () => {
  assert.strictEqual(footSpeed({}, null), walk);
  assert.strictEqual(footSpeed({ ShiftLeft: true }, null), run);
  assert.strictEqual(footSpeed({ ShiftRight: true }, null), run);
  assert.strictEqual(footSpeed({ ShiftLeft: false }, null), walk);
});

test('the phone stick walks when pushed gently and runs when pushed right out', () => {
  assert.strictEqual(footSpeed({}, { len: 0.4 }), walk);
  assert.strictEqual(footSpeed({}, { len: 0.59 }), walk);   /* just under the threshold */
  assert.strictEqual(footSpeed({}, { len: 0.6 }), run);     /* at the threshold */
  assert.strictEqual(footSpeed({}, { len: 1 }), run);
  assert.strictEqual(footSpeed({ ShiftLeft: true }, { len: 0.4 }), run);   /* the Run button */
});
