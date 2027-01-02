const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = vm.createContext({});
  context.window = context;
  for (const f of ['data/atmosphere', 'weather']) {
    loadScript.run(fs.readFileSync(`${__dirname}/../js/${f}.js`, 'utf8'), context);
  }
  return vm.runInContext('RC', context);
}

test('mostly clear with no fog at all, with spells of every kind of weather', () => {
  const { weather, data } = load();
  const time = {}, seconds = 40000;
  let last = weather.stateAt(0);
  for (let t = 0; t < seconds; t++) {
    const s = weather.stateAt(t);
    time[s.name] = (time[s.name] || 0) + 1;
    if (s.name === 'clear') assert.ok(s.fog.near >= 1e6 && s.overcast === 0 && s.sun === 1, 'fog in clear air at ' + t);
    /* nothing jumps */
    assert.ok(Math.abs(s.sun - last.sun) < 0.05 && Math.abs(1 / s.fog.far - 1 / last.fog.far) < 0.001 &&
      Math.abs(s.wetness - last.wetness) < 0.05 && Math.abs(s.snow - last.snow) < 0.05, 'a jump at ' + t);
    last = s;
  }
  assert.ok(time.clear > seconds * 0.6);
  for (const kind of Object.keys(data.atmosphere.weather.kinds)) assert.ok(time[kind] > 0, kind);
  assert.ok(time.rain > time.fog && time.rain > time.storm && time.snow < time.rain);
});

test('two machines see the same weather, and the ground remembers it', () => {
  const a = load().weather, b = load().weather;
  b.stateAt(9000);
  assert.strictEqual(JSON.stringify(a.stateAt(5000)), JSON.stringify(b.stateAt(5000)));
  let wet = 0, dried = false, snow = 0, thawed = false;
  for (let t = 0; t < 40000; t += 5) {
    const s = a.stateAt(t);
    wet = Math.max(wet, s.wetness);
    snow = Math.max(snow, s.snow);
    if (wet > 0.5 && s.wetness === 0) dried = true;
    if (snow > 0.3 && s.snow === 0) thawed = true;
  }
  assert.ok(wet > 0.5 && dried && snow > 0.3 && thawed);
});
