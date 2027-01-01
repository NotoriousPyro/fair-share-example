/* node --test real-car/test/ — stock sounds as it did; fitted parts add
 * their layers, and a turbo whistles with its boost and lets it go. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function param() { return { value: 0, setTargetAtTime(v) { this.value = v; } }; }
function node() { return { gain: param(), frequency: param(), Q: param(), connect() {}, start() {} }; }

function load() {
  const window = { RC: {} };
  const hisses = [];
  window.RC.synth = { noiseVoice: o => hisses.push(o) };
  for (const file of ['tuning-engine', 'tuning-audio']) {
    vm.runInNewContext(fs.readFileSync(__dirname + '/../js/' + file + '.js', 'utf8'), { window, RC: window.RC });
  }
  const RC = window.RC;
  const ac = { currentTime: 0, createOscillator: node, createGain: node, createBiquadFilter: node,
    createBufferSource: node };
  const voice = { out: node(), lp: node(), eg: node(), sources: [], nodes: [] };
  const run = (seconds, load, more) => {
    for (let t = 0; t < seconds; t += 0.05) {
      RC.tuningEngine.step(0.05, 4000, load, (more && more.gear) || 2);
      RC.tuningAudio.drive(voice, Object.assign({ ac, noise: {}, rpm: 4000, f0: 140, load,
        fade: 1, gain: 0.1, cutoff: 2000, driving: true }, more));
    }
  };
  return { RC, voice, run, hisses };
}

const FAST = { turbo: 'turbo-conversion', stage: 'turbo-stage-2', exhaust: 'exhaust-race',
  intake: 'intake-race' };

test('a stock car gets no layers and its note is left alone', () => {
  const { RC, voice, run, hisses } = load();
  RC.tuningEngine.use({});
  run(2, 1);
  run(1, 0);
  assert.strictEqual(voice.sources.length, 0);
  assert.strictEqual(voice.lp.frequency.value, 0);
  assert.strictEqual(hisses.length, 0);
});

test('a turbo spools up under load, hisses on lift-off and on a gear change', () => {
  const { RC, voice, run, hisses } = load();
  RC.tuningEngine.use(FAST);
  run(0.1, 1);
  const early = RC.tuningAudio.info();
  run(3, 1);
  const full = RC.tuningAudio.info();
  assert.ok(full.boost > early.boost * 3 && full.whistle > early.whistle + 1500, 'the whistle climbs');
  assert.ok(voice.lp.frequency.value > 2000, 'the race exhaust opens the note');
  assert.strictEqual(voice.sources.length, 4);
  run(0.3, 0);
  assert.strictEqual(hisses.length, 1);
  assert.ok(RC.tuningAudio.info().boost < full.boost / 5);
  run(3, 1);
  run(0.1, 1, { gear: 3 });
  assert.strictEqual(hisses.length, 2, 'on the upshift');
});

test('no whistle from a car nobody is driving, and none far off', () => {
  const { RC, run, hisses } = load();
  RC.tuningEngine.use(FAST);
  run(3, 1, { driving: false });
  assert.strictEqual(RC.tuningAudio.info().boost, 0);
  run(3, 1, { fade: 0 });
  run(0.3, 0, { fade: 0 });
  assert.strictEqual(RC.tuningAudio.info().boost, 0);
  assert.strictEqual(hisses.length, 0);
});

test('back in a stock car the added layers fall silent', () => {
  const { RC, run } = load();
  RC.tuningEngine.use(FAST);
  run(3, 1);
  RC.tuningEngine.use({});
  run(0.5, 1);
  const info = RC.tuningAudio.info();
  assert.deepStrictEqual([info.exhaust, info.intake, info.boost], [0, 0, 0]);
});

test('the game loads it', () => {
  assert.match(fs.readFileSync(__dirname + '/../index.html', 'utf8'), /js\/tuning-audio\.js/);
});
