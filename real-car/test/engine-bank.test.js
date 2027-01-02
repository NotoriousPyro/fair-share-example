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
  const heard = name => player.layers[name].level;
  player.set(RC.engineBank.firing(5000), 1, 1, 0);
  assert.ok(heard('high') > 0 && heard('mid') > 0 && !heard('coastHigh') && !heard('coastLow'));
  assert.ok(player.layers.high.muffler.frequency.value > 10000, 'open under power');
  player.set(RC.engineBank.firing(5000), 0, 1, 0);
  assert.ok(heard('coastHigh') > 0 && heard('coastLow') > 0 && !heard('high') && !heard('mid'));
  assert.ok(player.layers.coastHigh.muffler.frequency.value < 1700, 'dull on the overrun');
  assert.strictEqual(player.sources.length, 6);
});

/* the real recordings, as a browser would decode them */
function decoded(name) {
  const wav = Buffer.from(RC.engineLoops.stock[name].wav, 'base64');
  const x = Float32Array.from({ length: (wav.length - 44) / 2 }, (_, i) => wav.readInt16LE(44 + i * 2) / 32768);
  return { buffer: { sampleRate: wav.readUInt32LE(24), getChannelData: () => x }, hz: RC.engineLoops.stock[name].hz };
}

test('the level holds through every crossover and at part throttle', () => {
  const loops = {};
  for (const name in RC.engineLoops.stock) loops[name] = decoded(name);
  const starts = {};
  const source = () => Object.assign(node(), { start(when, offset) { starts[this.buffer.sampleRate && offset] = when; } });
  const player = RC.engineBank.player(Object.assign({}, ac, { createBufferSource: source }), loops, node());
  assert.strictEqual(new Set(Object.values(starts)).size, 1, 'all start together');
  /* the mix of the loops' repeating cycles and their noise, added up */
  function loudness(hz, load) {
    player.set(hz, load, 1, 0);
    const mix = new Float64Array(64);
    let noise = 0;
    for (const name in loops) {
      const s = loops[name].study, g = player.layers[name].level;
      s.cycle.forEach((v, i) => { mix[i] += g * v; });
      noise += g * g * (s.rms * s.rms - s.cycle.reduce((sum, v) => sum + v * v, 0) / 64);
    }
    return Math.sqrt(noise + mix.reduce((sum, v) => sum + v * v, 0) / 64);
  }
  const all = [];
  for (let rpm = 900; rpm <= 6000; rpm += 100) {
    for (const load of [0, 0.25, 0.5, 0.75, 1]) all.push(loudness(rpm / 30, load));
  }
  const spread = 20 * Math.log10(Math.max(...all) / Math.min(...all));
  assert.ok(spread < 3, 'dB between the loudest and the quietest: ' + spread);
});
