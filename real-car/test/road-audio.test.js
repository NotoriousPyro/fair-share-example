/* node --test real-car/test/ — the recorded road layer: loops.js packs
 * decodable 22050 Hz mono WAVs, map() blends surface, speed, wetness and
 * slip into layer gains, and the game loads the module. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

function loadRoadAudio() {
  const context = { window: {} };
  context.window.RC = {};
  context.RC = context.window.RC;
  vm.createContext(context);
  vm.runInContext(read('js/sounds/road-audio.js'), context);
  return context.RC.roadAudio;
}

test('loops.js packs decodable 22050 Hz mono WAVs for every layer', () => {
  const context = { window: {} };
  context.window.RC = {};
  context.RC = context.window.RC;
  vm.createContext(context);
  vm.runInContext(read('assets/audio/road/loops.js'), context);
  const packs = context.window.RC.roadLoops;
  assert.ok(packs, 'RC.roadLoops registers');
  const loops = { tarmac: [2, 4], tarmacFast: [2, 4], gravel: [2, 4], wind: [2, 4], rain: [2, 4] };
  for (const [name, [min, max]] of Object.entries(loops)) {
    const e = packs[name];
    assert.ok(e && typeof e.wav === 'string', name + ' packed');
    assert.ok(typeof e.kmh === 'number' && e.kmh > 0, name + ' has its reference speed');
    const b = Buffer.from(e.wav, 'base64');
    assert.strictEqual(b.toString('ascii', 0, 4), 'RIFF', name + ' RIFF');
    assert.strictEqual(b.toString('ascii', 8, 12), 'WAVE', name + ' WAVE');
    assert.strictEqual(b.readUInt32LE(24), 22050, name + ' 22050 Hz');
    assert.strictEqual(b.readUInt16LE(22), 1, name + ' mono');
    assert.strictEqual(b.readUInt16LE(34), 16, name + ' 16-bit');
    const seconds = b.readUInt32LE(40) / (22050 * 2);
    assert.ok(seconds >= min && seconds <= max, name + ' duration ' + seconds.toFixed(2) + 's in range');
  }
  for (const name of ['shiftUp', 'shiftDown']) {
    const e = packs[name];
    assert.ok(e && typeof e.wav === 'string', name + ' packed');
    const b = Buffer.from(e.wav, 'base64');
    assert.strictEqual(b.toString('ascii', 0, 4), 'RIFF', name + ' RIFF');
    const seconds = b.readUInt32LE(40) / (22050 * 2);
    assert.ok(seconds > 0.2 && seconds < 1.0, name + ' is a short one-shot');
  }
});

test('map() blends surface, speed, wetness and slip into layer gains', () => {
  const R = loadRoadAudio();
  assert.ok(R && typeof R.map === 'function', 'module registers');

  const still = R.map({ kmh: 0, surface: 'asphalt' });
  for (const k of ['tarmac', 'tarmacFast', 'gravel', 'grass', 'wind', 'rain']) {
    assert.strictEqual(still[k], 0, 'silent at standstill: ' + k);
  }

  const city = R.map({ kmh: 60, surface: 'asphalt' });
  assert.ok(city.tarmac > 0 && city.tarmacFast > 0, 'tarmac layers blend at 60 km/h');
  assert.strictEqual(city.gravel, 0, 'no gravel on tarmac');
  assert.ok(city.wind > 0, 'wind builds with speed');
  assert.strictEqual(city.rain, 0, 'no rain when dry');

  const fast = R.map({ kmh: 110, surface: 'asphalt' });
  assert.strictEqual(fast.tarmac, 0, 'the slow loop hands over at its reference speed');
  assert.ok(fast.tarmacFast > 0, 'the fast loop takes over');
  assert.ok(fast.wind > city.wind, 'wind grows with speed');

  const gravel = R.map({ kmh: 60, surface: 'gravel' });
  assert.ok(gravel.gravel > 0, 'gravel layer on gravel');
  assert.strictEqual(gravel.tarmac, 0, 'no tarmac on gravel');
  assert.strictEqual(gravel.tarmacFast, 0, 'no fast tarmac on gravel');

  const grass = R.map({ kmh: 60, surface: 'grass' });
  assert.ok(grass.grass > 0 && grass.grass < gravel.gravel, 'grass is a softer rustle than gravel');
  assert.strictEqual(grass.gravel + grass.tarmac + grass.tarmacFast, 0, 'no stones or tarmac on grass');
  assert.ok(R.map({ kmh: 3, surface: 'grass', slip: 1 }).grass > 0.02, 'spinning on turf rustles');

  const verge = R.map({ kmh: 60, surface: 'grass', grassFraction: 0.5 });
  assert.ok(Math.abs(verge.grass - grass.grass / 2) < 1e-9, 'half on turf, half the rustle');
  assert.ok(Math.abs(verge.tarmac - city.tarmac / 2) < 1e-9, 'and half the tarmac');

  const concrete = R.map({ kmh: 60, surface: 'concrete' });
  assert.ok(Math.abs(concrete.tarmac - city.tarmac * 0.8) < 1e-9, 'concrete is the tarmac layer at 0.8');

  const wet = R.map({ kmh: 60, surface: 'asphalt', wetness: 1 });
  assert.strictEqual(wet.rain, 0, 'a road still wet after the rain makes no drops');
  assert.ok(R.map({ kmh: 0, rain: 1 }).rain > 0, 'falling rain is heard, standing too');
  assert.ok(wet.tarmac > city.tarmac, 'wet tarmac is louder');
  assert.ok(wet.tarmacFast > city.tarmacFast, 'wet fast tarmac is louder');

  const slip = R.map({ kmh: 60, surface: 'asphalt', slip: 1 });
  assert.ok(Math.abs(slip.tarmac - city.tarmac * 1.8) < 1e-9, 'slip raises the tyre noise 1.8x');
  assert.strictEqual(slip.wind, city.wind, 'slip does not touch the wind');

  const slow = R.map({ kmh: 0, surface: 'asphalt' });
  assert.strictEqual(slow.rateTarmac, 0.6, 'playback rate clamped low');
  const fastRate = R.map({ kmh: 300, surface: 'asphalt' });
  assert.strictEqual(fastRate.rateTarmac, 1.6, 'playback rate clamped high');
  assert.strictEqual(fastRate.rateGravel, 1.8, 'gravel rate clamped high');
  assert.strictEqual(fastRate.rateWind, 1.5, 'wind rate clamped high');
});

test('the game loads the road module between the engine bank and audio', () => {
  const page = read('index.html');
  const bank = page.indexOf('js/sounds/engine-bank.js');
  const road = page.indexOf('js/sounds/road-audio.js');
  const audio = page.indexOf('js/audio.js');
  assert.ok(bank >= 0 && road > bank && audio > road, 'script order engine-bank < road-audio < audio');
  const src = read('js/audio.js');
  for (const call of ['RC.roadAudio.buffers', 'RC.roadAudio.create', 'RC.roadAudio.map', 'v.road.shift']) {
    assert.ok(src.includes(call), 'audio.js calls ' + call);
  }
  const car = read('js/car.js');
  assert.ok(car.includes('state.surface = surface'), 'car.js exposes the surface');
});

test('the grass rustle is made once, as loud as the other loops, with nothing standing out', () => {
  const R = loadRoadAudio();
  const made = [];
  const node = () => ({ gain: {}, frequency: {}, Q: {}, connect() {}, start() {} });
  const ac = { sampleRate: 8000, currentTime: 0, createGain: node, createBiquadFilter: node,
    createBufferSource: node,
    createBuffer: (c, n) => { const data = new Float32Array(n); made.push(data); return { getChannelData: () => data }; } };
  R.create(ac, {}, node());
  R.create(ac, {}, node());
  assert.strictEqual(made.length, 1);
  const x = made[0], slice = 400;
  const levels = [];
  for (let i = 0; i + slice <= x.length; i += slice) {
    levels.push(Math.sqrt(x.subarray(i, i + slice).reduce((s, v) => s + v * v, 0) / slice));
  }
  const mean = levels.reduce((a, b) => a + b) / levels.length;
  assert.ok(Math.abs(mean - 0.12) < 0.01, 'level ' + mean);
  assert.ok(Math.max(...levels) < 1.6 * mean && Math.min(...levels) > 0.5 * mean, 'even');
  assert.ok(x.length / ac.sampleRate >= 6, 'a long way round');
});
