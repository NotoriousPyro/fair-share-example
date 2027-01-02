/* node --test real-car/test/ — flying is explained once, with the keys that
 * are bound, and stays listed on the Controls screen. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load(fine) {
  const said = [], window = { RC: {}, matchMedia: () => ({ matches: fine }) };
  const document = { createElement: () => ({ style: {} }), body: { appendChild() {} } };
  Object.assign(window, { window, document });
  vm.createContext(window);
  for (const name of ['data/inputMap', 'flight-guide']) {
    loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), window);
  }
  const hud = window.RC.hudNotices = { flash: (text) => said.push(text) };
  return { guide: window.RC.flightGuide, keys: window.RC.data.inputMap.keys, said, hud };
}

const craft = (kind, more) => Object.assign({ kind, grounded: true, speed: 0, climb: 0, mesh: { userData: {} } }, more);

test('each aircraft is explained once: aboard, up and coming down', () => {
  const { guide, said } = load(true);
  for (let i = 0; i < 3; i++) guide.update(craft('plane'), 0);
  assert.strictEqual(said.length, 1);
  assert.match(said[0], /W for power.*Space to take off/);
  guide.update(craft('plane', { grounded: false, speed: 40 }), 80);
  assert.match(said[1], /turn back.*bank.*Space/);
  guide.update(craft('plane', { grounded: false, speed: 35, climb: -3 }), 40);
  assert.match(said[2], /runway.*flaps|runway.*G,/);
  guide.update(craft('plane'), 0);                       /* aboard again */
  assert.strictEqual(said.length, 3);
  guide.update(craft('heli'), 0);
  assert.match(said[3], /lift off.*hover/);
});

test('the keys named are the bound ones, and a phone is told its pads', () => {
  const desk = load(true);
  desk.keys.yawLeft = ['KeyJ'];
  desk.keys.enterExit = ['KeyT'];
  const rows = JSON.stringify(desk.guide.rows(false));
  assert.match(rows, /J E is the rudder/);
  assert.match(rows, /press T\b/);
  const phone = load(false);
  phone.guide.update(craft('plane'), 0);
  assert.doesNotMatch(phone.said[0] + JSON.stringify(phone.guide.rows(true)), /Space|Shift|press /);
});

test('getting out takes the tip down', () => {
  const page = load(true), dropped = [];
  page.hud.drop = el => dropped.push(el);
  page.guide.quiet();
  page.guide.update(craft('plane'), 0);
  page.guide.quiet();
  assert.strictEqual(dropped.length, 1);
});

test('a helicopter is told how to pivot as soon as it hovers', () => {
  const { guide, said } = load(true);
  guide.update(craft('heli', { grounded: false }), 6);
  assert.match(said[0], /Q E pivot on the spot/);
});
