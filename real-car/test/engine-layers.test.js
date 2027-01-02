/* node --test real-car/test/ — the engine's layers: textures on one crank
 * phase, and load, revs and fitted parts each moving their own part. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const window = { RC: {} };
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/sounds/engine-layers.js', 'utf8'),
  { window, RC: window.RC, Float32Array });
const layers = window.RC.engineLayers;

const param = () => ({ value: 0, setTargetAtTime(v) { this.value = v; } });
const node = () => ({ gain: param(), frequency: param(), playbackRate: param(), Q: param(), connect() {} });
const ac = { currentTime: 1, sampleRate: 8000, createGain: node, createBiquadFilter: node,
  createBufferSource: () => Object.assign(node(), { start(when) { this.when = when; } }),
  createBuffer: (channels, length) => { const d = new Float32Array(length); return { getChannelData: () => d }; } };

const now = more => Object.assign({ f0: 100, rpm: 3000, load: 1, overrun: 0, speed: 20, gain: 0.1,
  tone: 1, parts: {} }, more);

test('the loops are textured, level and short of clipping', () => {
  for (const kind of ['exhaust', 'block', 'intake', 'driveline']) {
    const x = layers.render(kind, 8000);
    assert.strictEqual(x.length, 9600, kind);
    let mean = 0, square = 0, peak = 0;
    for (const v of x) { mean += v / x.length; square += v * v / x.length; peak = Math.max(peak, Math.abs(v)); }
    assert.ok(Math.abs(mean) < 0.02 && square > 0.02 && square < 0.05 && peak <= 1, kind);
  }
});

test('the loops are built one a call', () => {
  const fresh = Object.assign({}, ac);
  const calls = [1, 2, 3, 4].map(() => layers.ready(fresh));
  assert.deepStrictEqual(calls, [false, false, false, true]);
});

test('exhaust, block and intake keep one crank phase', () => {
  const engine = layers.create(ac, node(), now());
  assert.strictEqual(new Set(engine.sources.map(s => s.when)).size, 1, 'started together');
  engine.update(now({ f0: 160, rpm: 4800 }), 2);
  const rates = ['exhaust', 'block', 'intake'].map(n => engine.layers[n].source.playbackRate.value);
  assert.deepStrictEqual(rates, [2, 2, 2]);
});

test('lifting quietens intake and exhaust while the block goes on', () => {
  const engine = layers.create(ac, node(), now());
  const pull = Object.assign({}, engine.levels), bright = engine.layers.exhaust.filter.frequency.value;
  engine.update(now({ load: 0, overrun: 1 }), 2);
  assert.ok(engine.levels.intake < pull.intake / 5, 'the intake shuts');
  assert.ok(engine.levels.exhaust < pull.exhaust / 2, 'the exhaust settles');
  assert.ok(engine.layers.exhaust.filter.frequency.value < bright - 500, 'and softens');
  assert.strictEqual(engine.levels.block, pull.block);
});

test('a race exhaust changes the exhaust and nothing else', () => {
  const engine = layers.create(ac, node(), now());
  const stock = Object.assign({}, engine.levels), bright = engine.layers.exhaust.filter.frequency.value;
  engine.update(now({ parts: { exhaust: 'exhaust-race' } }), 2);
  assert.ok(engine.levels.exhaust > stock.exhaust * 1.5);
  assert.ok(engine.layers.exhaust.filter.frequency.value > bright);
  for (const other of ['block', 'intake', 'driveline']) assert.strictEqual(engine.levels[other], stock[other]);
});

test('the transmission is silent standing still', () => {
  const engine = layers.create(ac, node(), now({ speed: 0 }));
  assert.strictEqual(engine.levels.driveline, 0);
});
