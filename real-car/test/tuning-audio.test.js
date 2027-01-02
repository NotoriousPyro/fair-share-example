/* node --test real-car/test/ — what is fitted is heard: the parts change the
 * engine itself, and a turbo sings with its shaft and lets its pressure go
 * once. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function load() {
  const game = { console, Math };
  game.window = game;
  vm.createContext(game);
  ['tuning-engine', 'sounds/engine-geometry', 'sounds/engine-pipes', 'sounds/engine-resonance',
    'sounds/engine-boost', 'sounds/engine-gears', 'sounds/engine-cycle', 'sounds/engine-families', 'sounds/engine-parts', 'tuning-audio']
    .forEach(f => loadScript.run(read('js/' + f + '.js'), game));
  return game.RC;
}

const TURBO = { turbo: 'turbo-conversion', stage: 'turbo-stage-2' };
const RATE = 24000;
const rms = x => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

/* the drivetrain at 4000 rpm for a while; what the sound is told at the end */
function drive(RC, clock, seconds, pedal, gear = 2, driving = true) {
  let told;
  for (let t = 0; t < seconds; t += 0.05) {
    clock.t += 0.05;
    RC.tuningEngine.step(0.05, 4000, pedal, gear);
    told = RC.tuningAudio.turbo(RC.tuningEngine.state, { t: clock.t, rpm: 4000, load: pedal, driving });
  }
  return told;
}

test('one release for a lift or an upshift, and the shaft coasts on', () => {
  const RC = load(), clock = { t: 0 };
  RC.tuningEngine.use(TURBO);
  const early = drive(RC, clock, 0.1, 1), full = drive(RC, clock, 3, 1);
  assert.ok(full.boost > early.boost * 2 && full.rotor > early.rotor * 2, 'it spools');
  const lifted = drive(RC, clock, 0.3, 0);
  assert.strictEqual(lifted.vents - full.vents, 1);
  assert.ok(lifted.vented > 0.3 && lifted.rotor > full.rotor * 0.6 && lifted.boost < full.boost / 3);
  assert.strictEqual(drive(RC, clock, 1, 0).vents, lifted.vents, 'not again while off');
  drive(RC, clock, 3, 1);
  assert.strictEqual(drive(RC, clock, 1, 1, 3).vents, lifted.vents + 1, 'on the upshift');
});

test('no turbo on a car without one, nor on one nobody drives', () => {
  const RC = load(), clock = { t: 0 };
  RC.tuningEngine.use({ exhaust: 'exhaust-race' });
  const stock = drive(RC, clock, 2, 1);
  assert.deepStrictEqual([stock.rotor, stock.boost, stock.flow, stock.vents], [0, 0, 0, 0]);
  RC.tuningEngine.use(TURBO);
  drive(RC, clock, 2, 1);
  const left = drive(RC, clock, 0.5, 0, 2, false);
  assert.deepStrictEqual([left.rotor, left.boost, left.vents], [0, 0, 0]);
});

test('the shaft is a faint cue on a long pull, and plainer as it spins up', () => {
  const boost = RC => RC.engineBoost.create(RATE);
  /* how loud one pitch is in a sound */
  const tone = (x, hz) => {
    let re = 0, im = 0;
    x.forEach((v, i) => { re += v * Math.cos(2 * Math.PI * hz * i / RATE); im += v * Math.sin(2 * Math.PI * hz * i / RATE); });
    return 2 * Math.hypot(re, im) / x.length;
  };
  const RC = load();
  for (const stage of [0, 3]) {
    const turbo = boost(RC), at = 2400 * (1 - 0.07 * stage);
    turbo.tune({ rotor: 1, boost: 1, flow: 0.8, stage, vents: 0, vented: 0 });
    const play = seconds => Float32Array.from({ length: seconds * RATE }, () => turbo.run(0));
    /* the pitch itself takes a moment to get there */
    const spinning = tone(play(0.65).slice(0.4 * RATE), at);
    play(4);
    const held = tone(play(1), at);
    assert.ok(held > 0.004 && held < 0.02, 'stage ' + stage + ' holds ' + held);
    assert.ok(spinning > 3 * held, 'stage ' + stage + ' spins up at ' + spinning);
  }
});

test('the compressor is silent at rest, rushes with the shaft and vents once', () => {
  const RC = load(), boost = RC.engineBoost.create(RATE);
  let seed = 1;
  const noise = () => (seed = seed * 16807 % 2147483647) / 1073741823.5 - 1;
  const play = (controls, seconds) => {
    boost.tune(controls);
    return Float32Array.from({ length: seconds * RATE }, () => boost.run(noise()));
  };
  const still = { rotor: 0, boost: 0, flow: 0, stage: 0, vents: 0, vented: 0 };
  assert.strictEqual(rms(play(still, 1)), 0);
  const singing = play(Object.assign({}, still, { rotor: 1, boost: 1, flow: 0.8 }), 1);
  assert.ok(rms(singing) > 0.08 && singing.every(v => Math.abs(v) < 1));
  play(still, 1);
  const vent = play(Object.assign({}, still, { vents: 1, vented: 0.9 }), 1);
  assert.ok(rms(vent.slice(0, RATE / 5)) > 0.03, 'heard');
  assert.ok(rms(play(Object.assign({}, still, { vents: 1, vented: 0.9 }), 1)) < 0.001, 'and over');
});

test('fitted parts change the engine itself, and a stock car keeps its own', () => {
  const RC = load(), motor = RC.engineFamilies.FAMILIES.everyday.motor;
  assert.strictEqual(RC.engineParts.of(motor, { tyres: 'tyres-race' }), motor);
  const hear = (parts, rpm) => {
    const engine = RC.engineCycle.create(RATE);
    engine.receive({ spec: RC.engineParts.of(motor, parts), controls: { rpm, load: 1 } });
    const buses = [0, 1, 2].map(() => new Float32Array(RATE));
    engine.render(...buses, RATE);
    return buses;
  };
  const stock = hear({}, 3000);
  for (const [part, bus] of [['exhaust', 0], ['intake', 1], ['cams', 0], ['manifold', 0], ['turbo', 0],
    ['pistons', 2]]) {
    const parts = { [part]: part === 'turbo' ? 'turbo-conversion' : part + '-race' };
    assert.strictEqual(RC.engineParts.of(motor, parts), RC.engineParts.of(motor, { ...parts }), part);
    const heard = hear(parts, 3000)[bus];
    const differs = Float32Array.from(heard, (v, i) => v - stock[bus][i]);
    /* pistons only firm up the knock of the block */
    assert.ok(rms(differs) > (part === 'pistons' ? 0.02 : 0.08) * rms(stock[bus]), part);
  }
  assert.ok(rms(hear({ intake: 'intake-race' }, 3000)[1]) > 1.1 * rms(stock[1]), 'a freer intake breathes louder');
});

test('the game and the audio thread load it', () => {
  const page = read('index.html');
  for (const file of ['sounds/engine-boost.js', 'sounds/engine-parts.js', 'tuning-audio.js']) {
    assert.ok(page.includes('js/' + file), file);
  }
  assert.ok(read('js/sounds/engine-acoustics.js').includes('js/sounds/engine-boost.js'));
});
