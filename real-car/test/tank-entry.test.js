/* node --test real-car/test/ — taking an army tank from its crew. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

function start() {
  const scene = new THREE.Scene(), took = [], back = [], gone = [];
  const state = { mode: 'foot', pos: new THREE.Vector3(2.6, 0, 0), heading: 0 };
  const turret = new THREE.Group(), group = new THREE.Group();
  group.add(turret);
  const tank = { group, turret, hatch: { x: 0.55, y: 0.95, z: 0.35 }, state: { pos: new THREE.Vector3(), heading: 0, speed: 0 },
    bounds: { halfWidth: 1.75, halfLength: 3.45 }, update() {}, dispose() { gone.push(1); } };
  const unit = { tank }, units = [unit];
  const camera = new THREE.PerspectiveCamera();
  const RC = {
    armyResponse: { units, capture: u => units.splice(units.indexOf(u), 1),
      release: u => { back.push(u); units.push(u); } },
    arrest: {}, weapons: { cancelFire() {} }, police: { report() {} }, hud: { flash() {} },
    player: { state, touch: () => false, alight() {} },
    car: { groundHeight: () => 0, removeDynamicStatic() {}, health: { state: () => 'ok' } },
    camera: { camera, getMode: () => 'chase', setMode() {} },
    core: { scene }, models: { characters: { officer: () => new THREE.Group() } },
    tankDrive: { take: t => took.push(t) }, app: { getState: () => 'play' }
  };
  const element = () => ({ style: {}, setAttribute() {}, addEventListener() {},
    appendChild(child) { child.parentNode = this; } });
  const window = { RC, addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/tank-entry.js', 'utf8'),
    { window, RC, THREE, document: { createElement: element, body: { appendChild() {} } } });
  const entry = window.RC.tankEntry;
  const run = (seconds, every) => {
    for (let t = 0, i = 0; t < seconds; t += 0.05, i++) {
      if (every && i % every === 0) entry.press();
      entry.flee(0.05);
      entry.update(0.05, new THREE.Group(), null, state);
    }
  };
  return { entry, run, state, tank, units, took, back, gone };
}

test('only a tank standing still beside him can be climbed', () => {
  const g = start();
  assert.ok(g.entry.reach(g.state.pos));
  assert.strictEqual(g.entry.reach(new THREE.Vector3(9, 0, 0)), null);
  g.tank.state.speed = 5;
  assert.strictEqual(g.entry.reach(g.state.pos), null);
});

test('dragging the commander out makes it his', () => {
  const g = start();
  g.entry.reach(g.state.pos).run();
  assert.strictEqual(g.units.length, 0, 'the army lets go of it at once');
  g.run(9, 4);
  assert.strictEqual(g.took[0], g.tank);
  assert.strictEqual(g.entry.active, false);
  assert.strictEqual(g.units.length, 0);
});

test('not fighting gets him thrown off, and the crew keep it', () => {
  const g = start();
  g.entry.reach(g.state.pos).run();
  g.run(10);
  assert.strictEqual(g.took.length, 0);
  assert.strictEqual(g.back.length, 1);
  assert.strictEqual(g.entry.active, false);
});

test('a new round in mid climb takes the tank away', () => {
  const g = start();
  g.entry.reach(g.state.pos).run();
  g.run(1);
  g.entry.reset();
  assert.strictEqual(g.gone.length, 1);
  assert.strictEqual(g.entry.active, false);
});
