/* node --test real-car/test/ — a weather picked in the cheats comes on,
 * stays, reaches friends alike, and Auto goes back without a jump. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function load(role) {
  const heard = {}, sent = [];
  const lan = { role, define: (type, spec) => { lan.valid = spec.valid; },
    on: (type, fn) => { heard[type] = fn; }, send: (type, data) => sent.push(data) };
  const context = vm.createContext({});
  context.window = context;
  context.RC = { lan, cheats: { editable: () => lan.role !== 'guest' } };
  for (const f of ['data/atmosphere', 'weather', 'lan/weather-choice']) {
    loadScript.run(fs.readFileSync(`${__dirname}/../js/${f}.js`, 'utf8'), context);
  }
  return { RC: context.RC, heard, sent, lan };
}
const same = (a, b) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b));

function smooth(weather, from, to) {
  let last = weather.stateAt(from);
  for (let t = from; t <= to; t += 0.5) {
    const s = weather.stateAt(t);
    assert.ok(Math.abs(s.sun - last.sun) < 0.1 && Math.abs(s.snow - last.snow) < 0.05 &&
      Math.abs(s.wetness - last.wetness) < 0.05 && Math.abs(1 / s.fog.far - 1 / last.fog.far) < 0.005, 'jump at ' + t);
    last = s;
  }
  return last;
}

test('clear, storm, snow and back to Auto; each stays and nothing jumps', () => {
  const { RC } = load('host'), w = RC.weather;
  w.update(30);
  RC.weatherChoice.set('storm');
  assert.strictEqual(w.state.blend, 0);
  const storm = smooth(w, 30, 400);
  assert.strictEqual(storm.name, 'storm');
  assert.ok(storm.wetness > 0.9);
  w.update(400);
  RC.weatherChoice.set('snow');
  const snow = smooth(w, 400, 900);
  assert.ok(snow.name === 'snow' && snow.snow > 0.9);
  w.update(900);
  RC.weatherChoice.set('auto');
  const early = smooth(w, 900, 912);
  assert.ok(early.snow > 0.8, 'it thaws, not vanishes');
  assert.strictEqual(smooth(w, 912, 1500).snow, 0);
  w.update(1);                       /* a new round */
  assert.strictEqual(RC.weatherChoice.mode(), 'auto');
});

test('friends and late joiners see the host\'s choice; a guest cannot pick', () => {
  const host = load('host'), guest = load('guest');
  host.RC.weather.update(50);
  host.RC.weatherChoice.set('fog');
  host.heard.join(2);
  const word = guest.lan.valid(host.sent.at(-1));
  assert.ok(word);
  guest.heard.weather(word, 1);
  same(guest.RC.weather.stateAt(80), host.RC.weather.stateAt(80));
  guest.RC.weatherChoice.set('rain');
  assert.strictEqual(guest.RC.weatherChoice.mode(), 'fog');
  guest.heard.end();
  assert.strictEqual(guest.RC.weatherChoice.mode(), 'auto');
});

test('a friend whose clock is a moment behind still sees it come on', () => {
  const host = load('host'), guest = load('guest');
  host.RC.weather.update(50);
  guest.RC.weather.update(49.5);
  host.RC.weatherChoice.set('storm');
  guest.heard.weather(host.sent.at(-1), 1);
  assert.strictEqual(guest.RC.weather.state.name, 'transition');
  assert.strictEqual(guest.RC.weather.update(54).name, 'transition');
  assert.strictEqual(guest.RC.weather.update(60).name, 'storm');
});
