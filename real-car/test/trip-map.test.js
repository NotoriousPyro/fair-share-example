/* node --test real-car/test/ — one large map: the radar opens the trip planner. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const read = file => fs.readFileSync(__dirname + '/../' + file, 'utf8');

test('a tap on the radar, on its caption or N all open the planner', () => {
  let opened = 0;
  const handlers = {};
  const launcher = { setAttribute() {}, contains: t => t === launcher, blur() {} };
  const RC = { arrest: {}, audio: {}, app: { getState: () => 'play',
    /* opening pauses first: enough to tell that it does */
    setState(s) { assert.strictEqual(s, 'pause'); opened++; throw new Error('paused'); } } };
  const document = { createElement: () => launcher,
    getElementById: () => ({ offsetHeight: 0 }) };
  const window = { RC, addEventListener: (type, fn) => { handlers[type] = fn; } };
  vm.runInNewContext(read('js/satnav-ui.js'), { window, RC, document });
  let tap;
  window.RC = RC;
  vm.runInNewContext('RC.satnavUI.bind(panel, function () {})', { RC,
    panel: { appendChild() {}, addEventListener: (type, fn) => { tap = fn; } } });
  const radar = { classList: { contains: c => c === 'minimap-canvas' } };
  assert.throws(() => tap({ target: radar }), /paused/);
  assert.throws(() => tap({ target: launcher }), /paused/);
  assert.throws(() => handlers.keydown({ code: 'KeyN', target: {}, preventDefault() {} }), /paused/);
  assert.strictEqual(opened, 3);
});

test('a large screen keeps the game in view round the planner', () => {
  assert.match(read('css/style.css'),
    /@media \(min-width: 761px\) and \(min-height: 501px\) \{\s*#trip \{\s*width: min\(/);
});

test('no hint or side button shows round it', () => {
  const rule = read('css/style.css').match(/body\.map-open :is\(([^)]*)\) \{ visibility: hidden !important; \}/);
  assert.ok(rule);
  for (const id of ['#launcher-line', '.shop-msg', '#player-enter-exit', '#btn-fire']) {
    assert.ok(rule[1].includes(id), id);
  }
});

test('the arrow, pin and route read the one shared position, never the parked car', () => {
  /* in a tank or a friend's vehicle the large map used to fall back to the
     car he left standing; every surface now reads satnavPosition */
  assert.match(read('js/satnav-map.js'), /function player\(\) \{\s*return RC\.satnavPosition\.state\(\);/);
  assert.match(read('js/satnav-pin.js'), /var me = RC\.satnavPosition\.state\(\);/);
  assert.match(read('js/satnav-route-layer.js'), /return RC\.satnavPosition\.here\(\);/);
  assert.match(read('js/minimap3d.js'), /var me = RC\.satnavPosition\.state\(\);/);
  assert.match(read('js/satnav-search.js'), /var me = RC\.satnavPosition\.state\(\);/);
  assert.match(read('js/satnav-ui.js'), /var player = RC\.satnavPosition\.state\(\);/);
  assert.match(read('js/satnav.js'), /own = RC\.satnavPosition\.state\(\);/);
  for (const f of ['js/satnav-map.js', 'js/minimap3d.js']) {
    assert.ok(!read(f).includes("mode === 'foot' ? RC.player.state : RC.car.state"), f + ' still falls back to the parked car');
  }
});
