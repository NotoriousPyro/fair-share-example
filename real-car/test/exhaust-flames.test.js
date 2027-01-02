/* node --test real-car/test/ — flames from a top build's tailpipes only. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function game(tips) {
  const window = { RC: {} };
  window.window = window;
  const context = vm.createContext(Object.assign(window, { THREE }));
  for (const file of ['tuning-engine', 'models/exhaust-plume', 'models/exhaust-flames']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + file + '.js', 'utf8'), context);
  }
  const RC = window.RC, mesh = new THREE.Group();
  for (let i = 0; i < (tips || 1); i++) {
    const outlet = new THREE.Object3D();
    outlet.name = 'exhaust-outlet';
    outlet.userData.radius = 0.056 + i * 0.012;
    outlet.position.x = i * 0.9;
    mesh.add(outlet);
  }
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

test('each ignition pulse sounds once per car, not per tip or frame', () => {
  const g = game(2);                                   /* two tailpipes */
  const calls = [];
  g.RC.audio = { exhaustPop: (mesh, intensity, rpm) => calls.push([intensity, rpm]) };
  g.RC.tuningEngine.use(TOP);
  g.drive(1, 1, 1);
  g.drive(0.1, 1, 2);                                  /* one hard shift */
  assert.strictEqual(g.flames.bursts(), 1, 'one burst');
  assert.strictEqual(g.flames.pulses(), 1, 'one ignition pulse');
  assert.strictEqual(calls.length, 1, 'sounded once, not once per tip or frame');
  assert.ok(calls[0][0] > 0 && calls[0][0] <= 1, 'intensity within 0..1: ' + calls[0][0]);
  assert.strictEqual(calls[0][1], 4200, 'with the rpm');
  assert.strictEqual(g.flames.burning(), 2, 'both tips show the same pulse');
});

test('a lift after a hard pull breaks into secondary pulses', () => {
  const g = game();
  g.RC.tuningEngine.use(TOP);
  g.drive(1, 1, 1);
  const bursts = g.flames.bursts(), pulses = g.flames.pulses();
  g.drive(0.05, 0, 1);                                 /* the lift */
  g.drive(1, 0, 1);                                    /* let it finish */
  assert.strictEqual(g.flames.bursts(), bursts + 1, 'one burst');
  assert.ok(g.flames.pulses() - pulses >= 2, 'the primary and its secondaries: ' +
    (g.flames.pulses() - pulses));
  assert.strictEqual(g.flames.burning(), 0, 'and out again');
});

test('a LAN pop shows for one frame at least, sounds once and clears', () => {
  const g = game();
  const remote = new THREE.Group(), outlet = new THREE.Object3D();
  outlet.name = 'exhaust-outlet';
  outlet.userData.radius = 0.06;
  remote.add(outlet);
  const calls = [];
  g.RC.audio = { exhaustPop: (mesh, intensity, rpm) => calls.push([intensity, rpm]) };
  const f = g.flames.on(remote);
  f.pop(0.9);
  assert.strictEqual(calls.length, 1, 'sounded at the onset');
  assert.strictEqual(calls[0][1], undefined, 'no rpm is known remotely');
  assert.ok(calls[0][0] > 0 && calls[0][0] <= 1);
  f.update(1 / 60);
  assert.ok(f.burning() > 0, 'showing');
  f.update(10);                                        /* one long frame */
  assert.ok(f.burning() > 0, 'still shown for that frame');
  f.update(1 / 60);
  assert.strictEqual(f.burning(), 0, 'out after');
  f.pop();
  f.clear();
  assert.strictEqual(f.burning(), 0, 'cleared');
});

test('changing car clears the old pipes and mounts the new', () => {
  const g = game();
  g.RC.tuningEngine.use(TOP);
  g.drive(1, 1, 1);
  g.drive(0.1, 1, 2);
  const old = g.RC.car.mesh;
  assert.ok(old.getObjectByName('exhaust-flame'), 'mounted on the first car');
  const other = new THREE.Group(), outlet = new THREE.Object3D();
  outlet.name = 'exhaust-outlet';
  outlet.userData.radius = 0.06;
  other.add(outlet);
  g.RC.car.mesh = other;
  g.RC.player.state.car = { mesh: other };
  g.drive(0.5, 1, 3);                                   /* the rest expires */
  g.drive(0.1, 1, 4);                                   /* a fresh hard shift */
  assert.ok(!old.getObjectByName('exhaust-flame'), 'the old car is cleared');
  assert.ok(other.getObjectByName('exhaust-flame'), 'the new car has its own');
});

test('a pulse draws the whole plume, and its bumper glow has no hard edge', () => {
  const g = game();
  g.RC.tuningEngine.use(TOP);
  g.drive(1, 1, 1);
  g.drive(0.02, 1, 2);
  const flame = g.RC.car.mesh.getObjectByName('exhaust-flame');
  assert.ok(flame.visible && flame.geometry.instanceCount > 20, 'many puffs in one draw');
  const bumper = g.RC.car.mesh.getObjectByName('exhaust-outlet').children
    .find(o => o.isMesh && !/exhaust-(glow|flame)/.test(o.name));
  const p = bumper.geometry.attributes.position, c = bumper.geometry.attributes.color;
  for (let i = 0; i < p.count; i++) {
    if (Math.hypot(p.getX(i), p.getY(i)) > 0.01) assert.strictEqual(c.getW(i), 0, 'the rim fades out');
  }
});

test('the flame moves on through a pulse, and the next pulse has another shape', () => {
  const g = game();
  const pipe = g.flames.on(g.RC.car.mesh);
  pipe.pop(1);
  pipe.update(1 / 60);
  const u = g.RC.car.mesh.getObjectByName('exhaust-flame').material.uniforms;
  const first = { t: u.uT.value, shape: u.uSeed.value };
  pipe.update(1 / 60);
  assert.ok(u.uT.value > first.t, 'moves on');
  assert.strictEqual(u.uSeed.value, first.shape, 'one shape all through');
  pipe.update(10);
  pipe.update(1 / 60);
  pipe.pop(1);
  pipe.update(1 / 60);
  assert.notStrictEqual(u.uSeed.value, first.shape);
});
