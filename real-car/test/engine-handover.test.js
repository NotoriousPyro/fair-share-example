/* node --test real-car/test/ — the engine is not lost when the car changes,
 * or when its recordings are late or will not load. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const param = () => ({ value: 1, setTargetAtTime(v) { this.value = v; }, cancelScheduledValues() {},
  setValueAtTime(v) { this.value = v; }, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {} });

/* the bank over a page whose scripts and decoder answer when told to */
function game() {
  const scripts = [], decodes = [], sources = [];
  const node = () => ({ buffer: null, gain: param(), frequency: param(), playbackRate: param(), Q: {},
    connect() {}, disconnect() {}, start() {}, stop(at) { this.stopped = at || 0; } });
  const ac = { currentTime: 10, sampleRate: 100, createGain: node, createBiquadFilter: node,
    createBufferSource: () => { const s = node(); sources.push(s); return s; },
    createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }),
    decodeAudioData: (data, ok, bad) => { decodes.push({ ok: () => ok({}), bad }); } };
  const RC = {
    synth: { outputNode: () => Object.assign(node(), { context: ac }), contextState: () => 'running' },
    app: { getState: () => 'play' }, car: { state: { speed: 5, rpm: 2000, gear: 2 }, mesh: {} },
    player: { state: { mode: 'driving' } }
  };
  const document = { head: { appendChild: s => scripts.push(s) }, createElement: () => ({ remove() {} }) };
  const window = { RC };
  const context = vm.createContext({ window, RC, document, Math, Uint8Array, Float32Array, Float64Array,
    atob: s => Buffer.from(s, 'base64').toString('binary'), setTimeout: f => f() });
  ['engine-bank', 'engine-state'].forEach(n => vm.runInContext(read('js/sounds/' + n + '.js'), context));
  RC.engineFamilies = { FAMILIES: {
    everyday: { set: 'stock', pitch: 1, low: 0, tone: 1, level: 1, pull: 0 },
    heavy: { set: 'heavy', pitch: 1, low: 0, tone: 1, level: 1, pull: 0 } },
  of: mesh => mesh.heavy ? 'heavy' : 'everyday' };
  vm.runInContext(read('js/audio.js'), context);
  /* the newest script asked for arrives, and its two loops decode */
  const arrive = set => {
    RC.engineLoops = RC.engineLoops || {};
    RC.engineLoops[set] = { idle: { hz: 30, wav: '' }, low: { hz: 60, wav: '' } };
    scripts[scripts.length - 1].onload();
    decodes.splice(0).forEach(d => d.ok());
  };
  const frame = () => RC.audio.engine(2000);
  const playing = () => sources.filter(s => s.loop && s.buffer && !s.buffer.getChannelData && !s.buffer.length && s.stopped === undefined);
  return { RC, ac, scripts, decodes, sources, arrive, frame, playing };
}

test('the old engine plays on until the new one is ready, then gives way', () => {
  const g = game();
  g.frame();
  g.arrive('stock');
  g.frame();
  const sedan = g.playing();
  assert.strictEqual(sedan.length, 2);
  g.RC.car.mesh = { heavy: true };
  g.frame();
  g.frame();
  assert.deepStrictEqual(g.playing(), sedan, 'still heard while the truck loads');
  g.arrive('heavy');
  g.frame();
  assert.ok(sedan.every(s => s.stopped > g.ac.currentTime), 'faded out, not cut');
  assert.strictEqual(g.playing().length, 2);
});

test('a set that fails leaves the engine sounding and is asked for again only later', () => {
  const g = game();
  g.RC.car.mesh = { heavy: true };
  g.frame();
  g.scripts.find(s => s.src.includes('heavy')).onerror();
  g.frame();
  g.arrive('stock');
  g.frame();
  assert.strictEqual(g.playing().length, 2, 'the everyday engine stands in');
  const asked = g.scripts.length;
  g.frame();
  g.frame();
  assert.strictEqual(g.scripts.length, asked, 'not every frame');
  g.ac.currentTime += 6;
  g.frame();
  assert.strictEqual(g.scripts.length, asked + 1);
  g.arrive('heavy');
  g.frame();
  assert.strictEqual(g.playing().length, 2);
});

test('a rapid switch back keeps only the outgoing and incoming banks', () => {
  const g = game();
  g.frame();
  g.arrive('stock');
  g.frame();
  g.RC.car.mesh = { heavy: true };
  g.frame();
  g.arrive('heavy');
  g.frame();
  g.ac.currentTime += 0.1;
  g.RC.car.mesh = {};
  g.frame();
  const live = g.sources.filter(s => s.loop && s.buffer && !s.buffer.getChannelData && !s.buffer.length &&
    (s.stopped === undefined || s.stopped > g.ac.currentTime));
  assert.strictEqual(live.length, 4, 'two loops from each of two banks, not three banks');
});

test('a recording that will not decode, or throws, is tried again', () => {
  const g = game();
  const bank = g.RC.engineBank;
  g.RC.engineLoops = { stock: { idle: { hz: 30, wav: '' } } };
  assert.strictEqual(bank.buffers(g.ac, 'stock'), null);
  g.decodes.splice(0)[0].bad();
  assert.strictEqual(bank.buffers(g.ac, 'stock'), null);
  assert.strictEqual(g.decodes.length, 0);
  g.ac.currentTime += 6;
  g.ac.decodeAudioData = () => { throw new Error('no decoder'); };
  assert.doesNotThrow(() => bank.buffers(g.ac, 'stock'));
  g.ac.currentTime += 6;
  g.ac.decodeAudioData = (data, ok) => ok({});
  bank.buffers(g.ac, 'stock');
  assert.ok(bank.buffers(g.ac, 'stock').idle);
});
