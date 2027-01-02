/* node --test real-car/test/*.test.js — a car that is finished smokes, then
 * burns, and only then explodes: time enough to get out. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function burningTown(mode) {
  const lit = [], deaths = [];
  const box = { textContent: '', style: {}, setAttribute() {} };
  const car = { parent: {}, position: { x: 0, z: 0 }, userData: {},
    getWorldPosition: v => Object.assign(v, { x: 0, y: 0, z: 0 }), traverse() {} };
  const state = { mode: mode, pos: { x: 0, z: 0 }, car: { mesh: car } };
  const RC = {
    data: { tuning: { car: {} }, physicsTuning: {} },
    tyreForces: { create: () => ({}) },
    core: { scene: { add() {}, traverse() {} } },
    player: { state: state },
    app: { getState: () => 'play', die: () => { deaths.push(1); } },
    camera: { setMode() {} }, vehicleEntry: { cancel() {} },
    audio: { horn() {}, siren() {}, crackle() {}, explosion() {} },
    carFirefx: {
      ignite: (t, o) => { const h = { group: {}, spread: o.spread, thin: o.thin }; lit.push(h); return h; },
      remove: h => { h.out = true; }, explode: () => null, burnt: () => null
    }
  };
  const window = { RC, dispatchEvent() {} };
  const source = fs.readFileSync(__dirname + '/../js/car.js', 'utf8')
    .replace('    health: {', '    tickFire: updateHealth,\n    health: {');
  const context = { window, RC, CustomEvent: function () {}, console,
    document: { body: { appendChild() {}, classList: { contains: () => false } },
      createElement: () => box } };
  context.self = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(__dirname + '/../js/vendor/three.min.js', 'utf8'), context);
  context.THREE = context.THREE || window.THREE;
  loadScript.run(source, context);
  const wait = s => { for (let t = 0; t < s - 1e-9; t += 0.1) RC.car.tickFire(0.1); };
  return { RC, car, state, lit, deaths, box, wait, health: RC.car.health };
}

test('a damaged car smokes before anything burns', () => {
  const { car, lit, box, health, wait } = burningTown('driving');
  health.damage(car, 70);
  wait(0.1);
  assert.strictEqual(health.state(car), 'ok');
  assert.ok(lit.length === 1 && lit[0].thin);
  assert.match(box.textContent, /smoking/i);
});

test('one huge blow still gives smoke, then growing flames, then the blast', () => {
  const { car, lit, box, deaths, health, wait } = burningTown('driving');
  health.damage(car, 1000);
  const fire = lit[0];
  wait(3);
  assert.strictEqual(fire.spread, 0, 'smoke first');
  assert.match(box.textContent, /GET OUT/);
  wait(1.5);
  const small = fire.spread;
  assert.ok(small > 0 && small < 0.6);
  wait(5);
  assert.strictEqual(fire.spread, 1);
  assert.strictEqual(health.state(car), 'burning', 'a real escape window');
  wait(3);
  assert.strictEqual(health.state(car), 'burnt');
  assert.strictEqual(deaths.length, 1, 'he who stayed in dies');
});

test('getting out in time saves him, and the car burns on', () => {
  const { car, state, box, deaths, health, wait } = burningTown('driving');
  health.damage(car, 1000);
  wait(6);
  state.mode = 'foot';
  wait(0.1);
  assert.match(box.textContent, /GET CLEAR/);
  state.pos.x = 30;
  health.damage(car, 1000);                 /* more damage starts nothing over */
  wait(6.2);
  assert.strictEqual(health.state(car), 'burnt');
  assert.strictEqual(deaths.length, 0);
  assert.strictEqual(box.style.display, 'none');
});

test('aboard a tank the warning calls it a tank', () => {
  const { RC, car, box, health, wait } = burningTown('tank');
  health.damage(car, 1000);
  wait(1);
  assert.match(box.textContent, /THE TANK IS CATCHING FIRE/);
  wait(5);
  assert.match(box.textContent, /^TANK ON FIRE/);
});
