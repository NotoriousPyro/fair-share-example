/* node --test real-car/test/ — the tanks of a five-star chase. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

/* One long street, the player at its end, tanks that are only a position. */
function start() {
  const shots = [], placed = [], struck = [];
  const nodes = {}, edges = [];
  for (let i = 0; i <= 20; i++) {
    nodes[i] = { x: 0, z: -i * 20 };
    if (i) edges.push({ a: i - 1, b: i, class: 'street' });
  }
  const military = { military: true, searching: false, lastSeen: null };
  const element = { style: {}, setAttribute() {} };
  const RC = {
    world: { graph: { nodes, edges } }, core: { scene: new THREE.Scene() },
    police: { response: () => military }, player: { state: { mode: 'driving' } },
    arrest: {}, audio: {},
    car: { state: { pos: new THREE.Vector3() }, groundHeight: () => 0, solidsNear: () => [],
      health: { state: () => 'ok', reset() {} },
      addDynamicStatic() {}, removeDynamicStatic() {} },
    satnav: { route: () => ({ ok: false }) },
    blast: { clear: () => true, detonate: (at, o) => shots.push({ at: at.clone(), kind: o.kind }) },
    /* the player's body, a metre round the middle of it */
    weapons: {
      shellMeets(from, step) {
        const line = new THREE.Line3(from, from.clone().add(step)), body = new THREE.Vector3(0, 1, 0);
        const point = line.closestPointToPoint(body, true, new THREE.Vector3());
        return point.distanceTo(body) < 1 ? { point, object: {} } : null;
      },
      shellStrike: () => struck.push('hit')
    },
    models: { armyTank: { create() {
      const group = new THREE.Group(), muzzle = new THREE.Object3D();
      group.add(muzzle);
      muzzle.position.y = 2;
      const state = { pos: new THREE.Vector3(), heading: 0, speed: 0 };
      placed.push(state);
      return { state, group, muzzle, bounds: { halfWidth: 1.75, halfLength: 3.45 },
        corners: () => [], aim: () => 0, dispose() {}, repair() {},
        drive(dt, i) {
          state.speed = i.brake ? 0 : (i.throttle || 0) * 10;
          state.heading += (i.steer || 0) * dt;
          state.pos.x -= Math.sin(state.heading) * state.speed * dt;
          state.pos.z -= Math.cos(state.heading) * state.speed * dt;
        },
        update() { group.position.copy(state.pos); } };
    } } }
  };
  const window = { RC };
  const document = { createElement: () => element, body: { appendChild() {} } };
  const context = vm.createContext({ window, RC, THREE, document });
  for (const name of ['tank-shells', 'army-response']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), context);
    RC.tankShells = window.RC.tankShells;
  }
  const army = window.RC.armyResponse;
  const run = seconds => { for (let t = 0; t < seconds; t += 0.05) army.update(0.05); };
  return { army, run, military, shots, placed, struck, banner: element };
}

test('two tanks at most set out, far off, and none before five stars', () => {
  const g = start();
  g.military.military = false;
  g.run(30);
  assert.strictEqual(g.army.units.length, 0);
  g.military.military = true;
  g.run(6.2);
  assert.strictEqual(g.army.units.length, 1);
  assert.ok(g.army.units[0].tank.state.pos.length() > 100);
  g.run(60);
  assert.strictEqual(g.army.units.length, 2);
});

test('a warning comes before the shell, which falls where the mark was laid', () => {
  const g = start();
  let warned = null;
  for (let t = 0; t < 60 && !g.shots.length; t += 0.05) {
    g.army.update(0.05);
    if (!warned && g.army.units.some(u => u.aim)) warned = t;
    if (warned !== null && t - warned < 2.3) assert.strictEqual(g.shots.length, 0);
  }
  assert.ok(warned !== null);
  assert.strictEqual(g.shots[0].kind, 'rocket');
  assert.strictEqual(g.shots[0].at.length() < 2, true);
  assert.deepStrictEqual(g.struck, ['hit']);
});

test('they leave when the chase ends and are gone at once after a reset', () => {
  const g = start();
  g.run(30);
  g.military.military = false;
  g.run(60);
  assert.strictEqual(g.army.units.length, 0);
  g.military.military = true;
  g.run(30);
  g.army.reset();
  assert.strictEqual(g.army.units.length, 0);
});
