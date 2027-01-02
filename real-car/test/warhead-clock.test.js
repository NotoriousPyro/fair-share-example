/* node --test real-car/test/warhead-clock.test.js — the planted warhead goes
 * off on time whatever the host is doing. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = file => fs.readFileSync(__dirname + '/../js/' + file, 'utf8');

/* app.js's own frame step and warhead.js; everything else does nothing */
function game() {
  const nothing = new Proxy(function () {}, {
    get: (t, k) => k === Symbol.toPrimitive ? () => 0 : nothing, apply: () => nothing });
  const blasts = [], lan = { id: 0 }, flying = { on: false };
  const real = {
    lan,
    flight: { active: () => flying.on, ambient() {}, quiet() {}, update() {} },
    blast: { detonate: (at, how) => blasts.push([at.x, how.kind]), update() {} },
    armyBunker: { vault: { warhead: {}, rest: {}, reach: 2, cradle: {} }, raiseAlarm() {}, update() {} },
    player: { state: { mode: 'foot', pos: { x: 5, y: 0, z: 0 }, heading: 0 }, touch: () => false, update() {}, pilot: x => x },
    models: new Proxy({ heavyWeapons: { make: () => ({ position: { x: 0, set(x) { this.x = x; } }, rotation: {}, traverse() {} }) } },
      { get: (t, k) => t[k] || nothing })
  };
  const RC = new Proxy(real, { get: (t, k) => k in t ? t[k] : nothing });
  const element = { style: {}, setAttribute() {} };
  const context = vm.createContext({ window: { RC }, RC, warmNewcomers() {},
    document: { createElement: () => element, body: { appendChild() {}, classList: { contains: () => false } } } });
  loadScript.run(read('warhead.js'), context);
  real.warhead = context.window.RC.warhead;
  const source = read('app.js').match(/\n  function update\(dt\) \{[\s\S]*?\n  \}\n/)[0];
  const app = vm.runInContext('(function () { var state = "play", menuEl, introActive;' + source +
    'return { run: function (s, seconds) { state = s; for (var t = 0; t < seconds * 10; t++) update(0.1); } }; })()', context);
  /* take it and plant it */
  context.window.RC.lanPopulation = null;
  app.run('play', 0.2);
  real.armyBunker.vault.action({ x: 0, y: 0, z: 0 }).run();
  real.warhead.use();
  app.run('play', 1);
  assert.strictEqual(real.warhead.use().reason, 'armed');
  return { app, blasts, flying, lan, warhead: real.warhead };
}

test('the host boards a helicopter before zero: it still goes off, once', () => {
  const g = game();
  g.app.run('play', 10);
  g.flying.on = true;
  g.app.run('play', 25);
  assert.deepStrictEqual(g.blasts.map(b => b[1]), ['warhead']);
  assert.strictEqual(g.warhead.state, 'spent');
  g.flying.on = false;
  g.app.run('play', 40);
  assert.strictEqual(g.blasts.length, 1);
});

test('alone it waits on pause; in a LAN game the clock runs on', () => {
  const g = game();
  g.app.run('pause', 40);
  assert.strictEqual(g.blasts.length, 0);
  g.lan.id = 1;
  g.app.run('pause', 40);
  assert.strictEqual(g.blasts.length, 1);
});
