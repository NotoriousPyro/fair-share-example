'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

test('the cockpit is built into the car: lined, plain seats away, no head at the eye', () => {
  const context = vm.createContext({});
  context.window = context;
  for (const file of ['vendor/three.min', 'models/cabin-materials', 'models/cabin-trim', 'models/fitted-cabin']) {
    loadScript.run((file.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  const { RC, THREE } = context;
  const part = name => () => { const g = new THREE.Group(); g.name = name; g.add(new THREE.Mesh(new THREE.BoxGeometry())); return g; };
  RC.models = { cockpit: { dashboard: part('dash'), wheel: part('wheel'), seat: part('seat'),
    frame: part('frame'), driver: part('driver'), weld: () => {}, footwell: 0.12, rim: { y: 0.945, z: -0.5 },
    rounded: (w, h, d, r, material, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      m.position.set(x || 0, y || 0, z || 0);
      return m;
    } },
    sedan: { windscreenPost: { ends: [[0.65, 0.23, -0.9], [0.48, 0.61, -0.255]], radius: 0.03 } } };
  const model = new THREE.Group(), skin = new THREE.Mesh(new THREE.BoxGeometry()), plain = new THREE.Group();
  skin.name = 'body-paint';
  plain.name = 'front-furniture';
  const door = new THREE.Group();
  door.name = 'doorLeft';
  door.position.set(-0.81, 0.1, -0.83);
  const old = new THREE.Group();
  old.name = 'body-door-plain-card';
  door.add(old);
  model.add(skin, plain, door);
  const cabin = RC.fittedCabin.fit(model);
  assert.equal(RC.fittedCabin.fit(model), cabin, 'once');
  assert.equal(plain.visible, false);
  assert.equal(skin.children[0].geometry, skin.geometry, 'the lining is the skin, from inside');
  assert.equal(skin.children[0].material.side, THREE.BackSide);
  assert.equal(cabin.driver.visible, false);
  assert.deepEqual(cabin.pillars.map(s => s.visible), [false, false], 'painted posts from outside');
  RC.fittedCabin.view(cabin, true);
  assert.deepEqual(cabin.pillars.map(s => s.visible), [true, true], 'trimmed posts from the seat');
  assert.ok(cabin.pillars[0].position.x < 0 && cabin.pillars[1].position.x > 0, 'one each side');
  assert.equal(cabin.driver.visible, true);
  const card = door.getObjectByName('door-card');
  assert.ok(card, 'the trim is part of its door, so it opens and is lost with it');
  door.updateMatrixWorld(true);
  const at = new THREE.Box3().setFromObject(card);
  assert.ok(at.min.x > -0.81 && at.max.x < -0.6 && at.max.y < 0.3, 'inside the door, below its window');
  const post = cabin.pillars[0].geometry.parameters.height;
  assert.ok(post > Math.hypot(0.17, 0.38, 0.645) + 0.1, 'the trim runs past both ends of the post');
  assert.equal(old.visible, false, 'no second card in front of it');
  const eye = RC.fittedCabin.anchors.eye;
  assert.ok(Math.abs(eye.x) < 0.5 && eye.y > 0.3 && eye.y < 0.7, 'the eye is inside the car, under its roof');
  RC.fittedCabin.dispose(model);
  assert.strictEqual(RC.fittedCabin.of(model), null);
  assert.strictEqual(plain.visible, true);
  assert.strictEqual(old.visible, true);
  assert.strictEqual(model.getObjectByName('fitted-cabin'), undefined);
  assert.strictEqual(skin.children.length, 0, 'the shared skin geometry is not disposed with its lining');
  assert.notStrictEqual(RC.fittedCabin.fit(model), cabin, 'a later fit starts clean');
});

test('nothing that stands on the cabin floor reaches down past the footwell', () => {
  const context = vm.createContext({});
  context.window = context;
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  context.document = { createElement: () => ({ getContext: () => ink }) };
  for (const file of ['vendor/three.min', 'models/cabin-materials', 'models/boost-dial', 'models/cockpit', 'models/cabin-trim',
    'models/cockpit-driver']) {
    loadScript.run((file.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  const { RC, THREE } = context, cockpit = RC.models.cockpit;
  const parts = { mats: RC.cabinTrim.centre(), seat: cockpit.seat(), driver: cockpit.driver() };
  for (const name of Object.keys(parts)) {
    parts[name].updateMatrixWorld(true);
    const lowest = new THREE.Box3().setFromObject(parts[name], true).min.y;
    assert.ok(lowest >= cockpit.footwell - 0.005, name + ' reaches down to ' + lowest.toFixed(3));
  }
});

test('the dashboard hands its reading to the turbo dial', () => {
  const context = vm.createContext({});
  context.window = context;
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  context.document = { createElement: () => ({ getContext: () => ink }) };
  for (const file of ['vendor/three.min', 'models/boost-dial', 'models/cockpit']) {
    loadScript.run((file.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  const dash = context.RC.models.cockpit.dashboard();
  const pod = dash.getObjectByName('cockpit-boost');
  assert.ok(pod, 'the cluster holds the pod');
  dash.userData.updateGauges(10, 2000, 0, 0.6);
  assert.strictEqual(pod.visible, true);
  dash.userData.updateGauges(10, 2000, 0, null);
  assert.strictEqual(pod.visible, false);
});

test('the hands aim at the rim the cockpit draws', () => {
  const context = vm.createContext({});
  context.window = context;
  context.RC = { models: { cockpit: { rim: { y: 2, z: -1 } } } };
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', 'fitted-cabin.js'), 'utf8'), context);
  const { rim } = context.RC.fittedCabin.anchors;
  // carried over at the fitted offset, like every other point
  assert.ok(Math.abs(rim.y - (2 - 0.72)) < 1e-9 && Math.abs(rim.z - (-1 - 0.08)) < 1e-9);
});
