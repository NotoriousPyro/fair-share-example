/* node --test real-car/test/ — flames from a top build's tailpipes only. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function game() {
  const window = { RC: {} };
  window.window = window;
  const context = vm.createContext(Object.assign(window, { THREE }));
  for (const file of ['tuning-engine', 'models/exhaust-flames']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + file + '.js', 'utf8'), context);
  }
  const RC = window.RC, mesh = new THREE.Group(), outlet = new THREE.Object3D();
  outlet.name = 'exhaust-outlet';
  mesh.add(outlet);
  let health = 'ok';
  RC.car = { mesh, health: { state: () => health } };
  RC.player = { state: { mode: 'driving', car: { mesh } } };
  const flames = RC.models.exhaustFlames;
  /* frames of driving; true if a jet showed in any */
  const drive = (seconds, load, gear) => {
    let shown = false;
    for (let t = 0; t < seconds * 60; t++) {
      RC.tuningEngine.step(1 / 60, 4200, load, gear);
      flames.update(1 / 60);
      shown = shown || flames.burning() > 0;
    }
    return shown;
  };
  return { RC, drive, flames, wreck: () => { health = 'burning'; } };
}

const TOP = { turbo: 'turbo-conversion', stage: 'turbo-stage-3' };

test('a top build spits on a hard shift and a lift, briefly', () => {
  const g = game();
  g.RC.tuningEngine.use(TOP);
  assert.ok(!g.drive(2, 1, 1), 'nothing while simply pulling');
  assert.ok(g.drive(0.1, 1, 2), 'shift');
  assert.ok(!(g.drive(1, 1, 2), g.flames.burning()), 'and out again');
  assert.ok(g.drive(0.3, 0, 2), 'lift');
  g.drive(1, 0, 2);
  assert.strictEqual(g.flames.burning(), 0);
});

test('a stock car and a dead engine stay dark', () => {
  const stock = game();
  stock.drive(1, 1, 1);
  assert.ok(!stock.drive(0.5, 1, 2) && !stock.drive(0.5, 0, 2));

  const g = game();
  g.RC.tuningEngine.use(TOP);
  g.drive(1, 1, 1);
  g.wreck();
  assert.ok(!g.drive(0.5, 1, 2) && !g.drive(0.5, 0, 2));
});

test('the glow is painted under the pipe: no light is added to the scene', () => {
  const g = game();
  const scene = new THREE.Scene();
  g.RC.core = { scene };
  g.RC.car.mesh.children[0].position.y = 0.3;
  g.RC.tuningEngine.use(TOP);
  g.drive(1, 1, 1);
  assert.ok(g.drive(0.1, 1, 2));
  assert.strictEqual(scene.children.length, 0);
  const glow = g.RC.car.mesh.getObjectByName('exhaust-glow');
  assert.ok(Math.abs(glow.getWorldPosition(new THREE.Vector3()).y - 0.1) < 1e-6);
});
