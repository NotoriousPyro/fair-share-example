/* node --test real-car/test/ — the live engine fires in time with the crank,
 * answers load and fuel cut, and is heard with or without a worklet. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const RATE = 48000;

function load(extra) {
  const game = Object.assign({ console, Math }, extra);
  game.window = game;
  vm.createContext(game);
  ['engine-geometry', 'engine-pipes', 'engine-resonance', 'engine-boost', 'engine-gears', 'engine-cycle', 'engine-families', 'engine-buffer', 'engine-acoustics']
    .forEach(n => loadScript.run(read('js/sounds/' + n + '.js'), game));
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
    const { engine } = run(FAMILIES[name].motor, { rpm: 3000, load: 1 });
    engine.fired.fill(0);
    const buses = [0, 1, 2].map(() => new Float32Array(RATE));
    engine.render(...buses, RATE);
    const total = engine.fired.reduce((a, b) => a + b);
    assert.ok(Math.abs(total - cylinders * 25) <= 1, name + ' fired ' + total);
    assert.ok(Math.max(...engine.fired) - Math.min(...engine.fired) <= 1, name);
  }
});

/* crank degrees between one firing and the next in each exhaust bank, a
   cycle's worth at a steady 3000 rpm, in the order they come */
function intervals(motor) {
  const engine = RC.engineCycle.create(RATE), banks = motor.runner.map(() => []);
  let done = 0;
  engine.receive({ spec: motor, controls: { rpm: 3000 } });
  engine.onFire = (cylinder, bank, sample) => banks[bank].push(done + sample);
  const buses = [0, 1, 2].map(() => new Float32Array(128));
  for (; done < RATE; done += 128) engine.render(...buses, 128);
  const degrees = 3000 * 6 / RATE;
  return banks.map((at, bank) => {
    const own = motor.bank.filter(b => b === bank).length, last = at.slice(-own - 1);
    return last.slice(1).map((t, i) => Math.round((t - last[i]) * degrees / 10) * 10);
  });
}

test('each engine fires its banks at the intervals of its layout', () => {
  const same = (name, expected) => intervals(FAMILIES[name].motor).forEach((gaps, bank) =>
    assert.deepStrictEqual(gaps.slice().sort((a, b) => a - b), expected[bank], name + ' bank ' + bank));
  same('everyday', [[180, 180, 180, 180]]);
  same('light', [[180, 180, 180, 180]]);
  same('van', [[180, 180, 180, 180]]);
  same('pumper', [[120, 120, 120, 120, 120, 120]]);
  same('police', [[240, 240, 240], [240, 240, 240]]);
  same('bike', [[270, 450]]);
  /* the cross-plane burble: neither bank of a V8 is even by itself */
  same('muscle', [[90, 180, 180, 270], [90, 180, 180, 270]]);
  same('ambulance', [[90, 180, 180, 270], [90, 180, 180, 270]]);
});

test('the sound is the same however the blocks are cut up', () => {
  const controls = { rpm: 2500, load: 0.6 };
  const whole = run(FAMILIES.everyday.motor, controls, 0.5);
  const pieces = run(FAMILIES.everyday.motor, controls, 0.5, 128);
  assert.ok(pieces.outlet.every((v, i) => v === whole.outlet[i]), 'tail pipe');
  assert.ok(pieces.block.every((v, i) => v === whole.block[i]), 'block');
});

test('the revs it is given are the revs it fires at, at idle and flat out', () => {
  for (const [name, rpm] of [['pumper', 800], ['pumper', 2300], ['muscle', 6500], ['bike', 6500]]) {
    const { engine } = run(FAMILIES[name].motor, { rpm, load: 1 });
    engine.fired.fill(0);
    engine.render(...[0, 1, 2].map(() => new Float32Array(RATE)), RATE);
    const total = engine.fired.reduce((a, b) => a + b);
    assert.ok(Math.abs(total - FAMILIES[name].motor.fire.length * rpm / 120) <= 2, name + ' ' + rpm);
  }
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

test('nearby engines drop secondary detail without changing their firing', () => {
  for (const name of ['everyday', 'muscle', 'pumper']) {
    const motor = FAMILIES[name].motor;
    const full = run(motor, { rpm: 3000, load: 0.7 }, 0.25, 128);
    const simple = run(Object.assign({}, motor, { simple: true }), { rpm: 3000, load: 0.7 }, 0.25, 128);
    assert.deepStrictEqual(Array.from(simple.engine.fired), Array.from(full.engine.fired), name + ' firing order');
    assert.notDeepStrictEqual(Array.from(simple.outlet), Array.from(full.outlet), name + ' simplified runners');
    assert.notDeepStrictEqual(Array.from(simple.block), Array.from(full.block), name + ' fewer resonances');
    for (const bus of [simple.outlet, simple.intake, simple.block]) {
      assert.ok(bus.every(v => Number.isFinite(v) && Math.abs(v) < 1), name + ' stays bounded');
    }
  }
});

test('a stationary nearby engine does not run its silent driveline', () => {
  const game = load();
  const create = game.RC.engineGears.create;
  let runs = 0;
  game.RC.engineGears.create = rate => {
    const gears = create(rate);
    return { tune: gears.tune, run: () => { runs++; return gears.run(); } };
  };
  const motor = Object.assign({}, game.RC.engineFamilies.FAMILIES.everyday.motor, { simple: true });
  const engine = game.RC.engineCycle.create(RATE);
  engine.receive({ spec: motor, controls: { rpm: 800, shaft: 0, ratio: 3, final: 4 } });
  engine.render(...[0, 1, 2].map(() => new Float32Array(128)), 128);
  assert.strictEqual(runs, 0);
});

test('a petrol engine coasting at speed is still heard about as much as idling', () => {
  for (const name of ['everyday', 'light']) {
    const motor = FAMILIES[name].motor;
    const coast = run(motor, { rpm: 3000, cut: 1 }), idle = run(motor, { rpm: 800 });
    assert.ok(rms(coast.outlet) > 0.4 * rms(idle.outlet), name);
  }
});

/* a voice on the page's own timer, on a clock the test moves */
function buffered() {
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
  return { ac, voice, starts, made, tick: () => tick && tick(), ticking: () => !!tick };
}

test('without a worklet blocks follow each other without a gap, over slow frames too', () => {
  const { ac, voice, starts, made, tick, ticking } = buffered();
  for (let i = 0; i < 100; i++) { ac.currentTime += 0.02; tick(); }
  starts.slice(1).forEach((at, i) => assert.ok(Math.abs(at - starts[i] - 1024 / 8000) < 1e-9, 'block ' + i));
  assert.ok(starts[starts.length - 1] > ac.currentTime, 'ahead of the clock');
  assert.ok(made.length <= 4, 'buffers are written over, not made anew: ' + made.length);
  voice.stop(ac.currentTime);
  tick();
  assert.ok(!ticking(), 'the timer ends with the voice');
});

test('a stall costs one gap, then enough is queued to cover the next, for a while', () => {
  const { ac, starts, made, tick } = buffered();
  const gaps = () => starts.slice(1).filter((at, i) => at - starts[i] > 1024 / 8000 + 1e-9).length;
  const pass = (seconds, step = 0.02) => {
    for (let t = 0; t < seconds - 1e-9; t += step) { ac.currentTime += step; tick(); }
  };
  const queued = () => starts[starts.length - 1] + 1024 / 8000 - ac.currentTime;
  pass(1);
  const short = queued();
  assert.ok(short < 0.3, 'little queued while all is well: ' + short);
  pass(0.3, 0.3);                       /* one slow frame */
  pass(0.2);
  assert.strictEqual(gaps(), 1);
  pass(0.16, 0.16);                     /* shorter than the queue now */
  assert.strictEqual(gaps(), 1, 'covered');
  for (let i = 0; i < 10; i++) { pass(2, 2); pass(0.1); }
  pass(1);
  assert.ok(queued() < 0.36 + 1024 / 8000, 'the queue has a limit');
  assert.ok(made.length <= 6, 'and so have the buffers: ' + made.length);
  pass(90);
  assert.ok(queued() <= short + 0.04, 'given up again once it keeps up');
});
