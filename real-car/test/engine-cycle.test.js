/* node --test real-car/test/ — the live engine fires in time with the crank,
 * answers load and fuel cut, and is heard with or without a worklet. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const RATE = 48000;

function load(extra) {
  const game = Object.assign({ console, Math }, extra);
  game.window = game;
  vm.createContext(game);
  ['engine-pipes', 'engine-resonance', 'engine-cycle', 'engine-families', 'engine-buffer', 'engine-acoustics']
    .forEach(n => vm.runInContext(read('js/sounds/' + n + '.js'), game));
  return game;
}
const { RC } = load();

/* `seconds` of one motor, in the blocks given: what came out and how often it fired */
function run(motor, controls, seconds = 1, size = RATE) {
  const engine = RC.engineCycle.create(RATE);
  engine.receive({ spec: motor, controls });
  const total = Math.round(seconds * RATE), buses = [0, 1, 2].map(() => new Float32Array(total));
  for (let at = 0; at < total; at += size) {
    const n = Math.min(size, total - at);
    engine.render(...buses.map(b => b.subarray(at, at + n)), n);
  }
  return { engine, outlet: buses[0], intake: buses[1], block: buses[2] };
}
const rms = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const FAMILIES = RC.engineFamilies.FAMILIES;

test('every family fires half its cylinders a revolution, all of them in turn', () => {
  for (const name in FAMILIES) {
    const cylinders = FAMILIES[name].motor.fire.length;
    assert.strictEqual(cylinders, FAMILIES[name].pitch * 4, name);
    const { engine } = run(FAMILIES[name].motor, { rpm: 3000, load: 1 });
    engine.fired.fill(0);
    const buses = [0, 1, 2].map(() => new Float32Array(RATE));
    engine.render(...buses, RATE);
    const total = engine.fired.reduce((a, b) => a + b);
    assert.ok(Math.abs(total - cylinders * 25) <= 1, name + ' fired ' + total);
    assert.ok(Math.max(...engine.fired) - Math.min(...engine.fired) <= 1, name);
  }
});

test('the muscle coupe fires its banks in turn, unevenly', () => {
  const engine = RC.engineCycle.create(RATE), fired = [];
  let done = 0;
  engine.receive({ spec: FAMILIES.muscle.motor, controls: { rpm: 3000 } });
  engine.onFire = (cylinder, bank, sample) => fired.push({ bank, at: done + sample });
  const buses = [0, 1, 2].map(() => new Float32Array(128));
  for (; done < RATE; done += 128) engine.render(...buses, 128);
  const last = fired.slice(-13);
  last.slice(1).forEach((f, i) => assert.notStrictEqual(f.bank, last[i].bank));
  const gaps = last.slice(1).map((f, i) => f.at - last[i].at);
  assert.ok(Math.max(...gaps) > 1.5 * Math.min(...gaps), 'gaps ' + gaps);
});

test('the sound is the same however the blocks are cut up', () => {
  const controls = { rpm: 2500, load: 0.6 };
  const whole = run(FAMILIES.everyday.motor, controls, 0.5);
  const pieces = run(FAMILIES.everyday.motor, controls, 0.5, 128);
  assert.ok(pieces.outlet.every((v, i) => v === whole.outlet[i]), 'tail pipe');
  assert.ok(pieces.block.every((v, i) => v === whole.block[i]), 'block');
});

test('load makes it louder, fuel cut quieter, and it keeps turning', () => {
  for (const name in FAMILIES) {
    const motor = FAMILIES[name].motor;
    const pull = run(motor, { rpm: 3000, load: 1 }), coast = run(motor, { rpm: 3000, cut: 1 });
    assert.ok(rms(pull.outlet) > 2.5 * rms(coast.outlet), name);
    assert.ok(rms(coast.outlet) > 0.01, name + ' still pumps');
    for (const bus of [pull.outlet, pull.intake, pull.block]) {
      assert.ok(bus.every(v => Math.abs(v) < 1), name + ' is bounded');
      assert.ok(Math.abs(bus.reduce((a, b) => a + b) / bus.length) < 0.03, name + ' has no DC');
    }
  }
});

test('without a worklet blocks follow each other without a gap, over slow frames too', () => {
  const starts = [], made = [];
  const ac = { currentTime: 1, sampleRate: 8000,
    createGain: () => ({ gain: {}, connect() {} }),
    createChannelSplitter: () => ({ connect() {} }),
    createBuffer: (channels, n) => {
      const data = Array.from({ length: channels }, () => new Float32Array(n));
      made.push(data);
      return { length: n, getChannelData: i => data[i] };
    },
    createBufferSource: () => { const s = { connect() {}, start(at) { starts.push(at); } }; return s; } };
  let tick;
  const game = load({ setInterval: f => { tick = f; return 1; }, clearInterval: () => { tick = null; } });
  const voice = game.RC.engineAcoustics.create(ac, {});
  voice.update(game.RC.engineFamilies.FAMILIES.everyday.motor, { rpm: 2000, load: 0.5 });
  assert.strictEqual(voice.kind(), 'buffer');
  for (let i = 0; i < 100; i++) { ac.currentTime += 0.02; tick(); }
  starts.slice(1).forEach((at, i) => assert.ok(Math.abs(at - starts[i] - 1024 / 8000) < 1e-9, 'block ' + i));
  assert.ok(starts[starts.length - 1] > ac.currentTime, 'ahead of the clock');
  assert.ok(made.length <= 4, 'buffers are written over, not made anew: ' + made.length);
  voice.stop(ac.currentTime);
  tick();
  assert.strictEqual(tick, null, 'the timer ends with the voice');
});
