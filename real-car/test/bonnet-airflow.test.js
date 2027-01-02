/* node --test real-car/test/ — a crash-loosened bonnet hangs open and
 * rattles; forward airflow at speed finishes tearing it off, up and over
 * the roof, without a second hit. Low speed only flutters, reverse never
 * launches it, and a latched or protected bonnet stays on. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* a panel pivot: a group at the panel's hinge with one flat box of skin */
function pivot(THREE, x, y, z, w, h, d) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  const skin = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    new THREE.MeshBasicMaterial());
  g.add(skin);
  return g;
}

function town() {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {} };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/inputMap', 'tyre-forces',
    'models/wheel-damage', 'vehicle-handling', 'data/transmissions', 'transmission', 'body-attitude',
    'vehicle-impact', 'vehicle-roll', 'car'].forEach(name => loadScript.run(
    fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  const { RC, THREE } = game;

  /* a sedan whose body carries the packed paint name, so the panels are
     cut; the cutter returns one pivot per panel, each a flat skin box */
  RC.models.sedan = () => {
    const g = new THREE.Group();
    g.userData.size = { x: 1.8, z: 4.5, height: 1.5 };
    g.userData.wheels = [];
    const paint = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.8, 4.5),
      new THREE.MeshBasicMaterial());
    paint.name = 'body-paint';
    g.add(paint);
    return g;
  };
  RC.models.sedanParts = {
    attach: () => ({
      bumper: pivot(THREE, 0, 0.4, -2.2, 1.7, 0.3, 0.3),
      hood: pivot(THREE, 0, 0.9, -1.2, 1.6, 0.06, 1.4),
      trunk: pivot(THREE, 0, 0.9, 1.8, 1.6, 0.06, 1.0),
      doorLeft: pivot(THREE, -0.9, 0.7, 0, 0.06, 0.6, 1.4),
      doorRight: pivot(THREE, 0.9, 0.7, 0, 0.06, 0.6, 1.4)
    }),
    attachRoad: () => null
  };

  RC.core = { scene: new THREE.Scene(), input: { keys: {} } };
  RC.car.init(RC.core.scene);
  return { RC, THREE, scene: RC.core.scene };
}

/* step the panel update at a set speed for a number of seconds */
function step(t, speed, seconds) {
  t.RC.car.state.speed = speed;
  t.RC.car.state.heading = 0;
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i++) t.RC.car.updatePanels(1 / 60);
}

function loosePanels(scene) {
  const found = [];
  scene.traverse(o => { if (o.name === 'loosePanel') found.push(o); });
  return found;
}

test('forward airflow at speed tears a crash-loosened bonnet off', () => {
  const t = town();
  const set = t.RC.car.panels(t.RC.car.mesh);
  assert.ok(set && set.hood, 'the bonnet is cut');
  set.hood.hangs = true;
  set.hood.work = 153;   /* MOUNT_LOOSE: crash-loosened, not yet broken */
  step(t, 30, 2);
  assert.strictEqual(set.hood.pivot.visible, false, 'the bonnet is gone');
  assert.strictEqual(set.hood.hangs, false, 'no longer hanging');
  const loose = loosePanels(t.scene);
  assert.strictEqual(loose.length, 1, 'a single departing bonnet: ' + loose.length);
});

test('low speed only flutters, it does not tear the bonnet off', () => {
  const t = town();
  const set = t.RC.car.panels(t.RC.car.mesh);
  set.hood.hangs = true;
  set.hood.work = 153;
  step(t, 4, 5);
  assert.strictEqual(set.hood.pivot.visible, true, 'still on the car');
  assert.strictEqual(set.hood.hangs, true, 'still hanging');
  assert.strictEqual(loosePanels(t.scene).length, 0, 'nothing departed');
});

test('reverse never launches the bonnet rearward', () => {
  const t = town();
  const set = t.RC.car.panels(t.RC.car.mesh);
  set.hood.hangs = true;
  set.hood.work = 153;
  step(t, -30, 3);
  assert.strictEqual(set.hood.pivot.visible, true, 'still on the car');
  assert.strictEqual(loosePanels(t.scene).length, 0, 'nothing departed');
});

test('a latched bonnet stays attached at any speed', () => {
  const t = town();
  const set = t.RC.car.panels(t.RC.car.mesh);
  /* hangs = false: latched or repaired */
  step(t, 40, 3);
  assert.strictEqual(set.hood.pivot.visible, true, 'still on the car');
  assert.strictEqual(loosePanels(t.scene).length, 0, 'nothing departed');
});

test('vehicle damage protection keeps the bonnet on', () => {
  const t = town();
  t.RC.cheats = { protectsVehicle: () => true };
  const set = t.RC.car.panels(t.RC.car.mesh);
  set.hood.hangs = true;
  set.hood.work = 153;
  step(t, 30, 3);
  assert.strictEqual(set.hood.pivot.visible, true, 'protected: still on');
  assert.strictEqual(loosePanels(t.scene).length, 0, 'nothing departed');
});

test('the torn-off state is reported as GONE and persists', () => {
  const t = town();
  const set = t.RC.car.panels(t.RC.car.mesh);
  set.hood.hangs = true;
  set.hood.work = 153;
  step(t, 30, 2);
  assert.strictEqual(set.hood.pivot.visible, false, 'torn off');
  /* conditionOf reports the bonnet as GONE (2), the same state a LAN
     handoff carries; PANELS order is bumper, hood, trunk, doorLeft, doorRight */
  const cond = t.RC.car.health.condition(t.RC.car.mesh);
  assert.ok(cond && cond.panels, 'the condition reports panels');
  assert.strictEqual(cond.panels[1], 2, 'GONE: the bonnet is missing');
  /* and it stays gone across further panel updates (camera changes etc.) */
  step(t, 0, 1);
  assert.strictEqual(set.hood.pivot.visible, false, 'still gone');
  assert.strictEqual(loosePanels(t.scene).length, 1, 'still one departing bonnet');
});

test('repair latches the bonnet back and clears the airflow work', () => {
  const t = town();
  const set = t.RC.car.panels(t.RC.car.mesh);
  set.hood.hangs = true;
  set.hood.work = 153;
  /* accumulate some airflow work but not enough to tear off */
  step(t, 20, 0.5);
  assert.ok(set.hood.airwork > 0, 'airflow work accumulated: ' + set.hood.airwork);
  assert.strictEqual(set.hood.pivot.visible, true, 'not yet torn off');
  /* repair: closePanels resets hangs, work and airwork */
  t.RC.car.health.restore(t.RC.car.mesh, null);
  assert.strictEqual(set.hood.hangs, false, 'latched again');
  assert.strictEqual(set.hood.airwork, 0, 'airflow work cleared');
  /* and at speed now it stays on */
  step(t, 30, 2);
  assert.strictEqual(set.hood.pivot.visible, true, 'repaired bonnet stays on');
});
