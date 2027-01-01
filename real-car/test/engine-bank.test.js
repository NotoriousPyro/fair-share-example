/* The recorded engine: every loop is there, and revs and load pick them. */
'use strict';
const test = require('node:test');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

global.window = { RC: {} };
global.RC = window.RC;
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
eval(read('js/sounds/engine-bank.js'));
eval(read('assets/audio/engines/stock/loops.js'));

const param = () => ({ value: 0, setTargetAtTime(v) { this.value = v; } });
const node = () => ({ gain: param(), frequency: param(), playbackRate: param(), connect() {}, start() {} });
const ac = { currentTime: 0, createGain: node, createBiquadFilter: node, createBufferSource: node };

test('six loops are packed as WAV with their firing rates', () => {
  const loops = RC.engineLoops.stock;
  assert.deepStrictEqual(Object.keys(loops).sort(), ['coastHigh', 'coastLow', 'high', 'idle', 'low', 'mid']);
  for (const name in loops) {
    assert.strictEqual(Buffer.from(loops[name].wav, 'base64').toString('ascii', 0, 4), 'RIFF');
    assert.ok(loops[name].hz > 20 && loops[name].hz < 220);
  }
});

test('the two loops either side of the revs share them at equal power', () => {
  assert.deepStrictEqual(RC.engineBank.weights(20, [28, 82, 132]), [1, 0, 0]);
  assert.deepStrictEqual(RC.engineBank.weights(200, [28, 82, 132]), [0, 0, 1]);
  const w = RC.engineBank.weights(100, [28, 82, 132]);
  assert.ok(w[0] === 0 && w[1] > 0 && w[2] > 0);
  assert.ok(Math.abs(w[1] * w[1] + w[2] * w[2] - 1) < 1e-9);
});

test('letting off changes the loops at the same revs', () => {
  const buffers = {};
  for (const name in RC.engineLoops.stock) buffers[name] = { buffer: {}, hz: RC.engineLoops.stock[name].hz };
  const player = RC.engineBank.player(ac, buffers, node());
  const [pull, coast] = player.nodes;
  player.set(RC.engineBank.firing(5000), 1, 1, 0);
  assert.ok(pull.gain.value > 0.99 && coast.gain.value < 0.01);
  assert.ok(player.weights.pull.high > 0 && player.weights.pull.mid > 0);
  player.set(RC.engineBank.firing(5000), 0, 1, 0);
  assert.ok(pull.gain.value < 0.01 && coast.gain.value > 0.99);
  assert.ok(player.weights.coast.coastHigh > 0 && player.weights.coast.coastLow > 0);
  assert.strictEqual(player.sources.length, 6);
});
