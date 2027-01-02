'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('the cockpit is built into the car: lined, plain seats away, no head at the eye', () => {
  const context = vm.createContext({});
  context.window = context;
  for (const file of ['vendor/three.min', 'models/fitted-cabin']) {
    vm.runInContext((file.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), context);
  }
  const { RC, THREE } = context;
  const part = name => () => { const g = new THREE.Group(); g.name = name; g.add(new THREE.Mesh(new THREE.BoxGeometry())); return g; };
  RC.models = { cockpit: { dashboard: part('dash'), wheel: part('wheel'), seat: part('seat'),
    frame: part('frame'), driver: part('driver') },
    sedan: { windscreenPost: { ends: [[0.65, 0.23, -0.9], [0.48, 0.61, -0.255]], radius: 0.03 } } };
  const model = new THREE.Group(), skin = new THREE.Mesh(new THREE.BoxGeometry()), plain = new THREE.Group();
  skin.name = 'body-paint';
  plain.name = 'front-furniture';
  model.add(skin, plain);
  const cabin = RC.fittedCabin.fit(model);
  assert.equal(RC.fittedCabin.fit(model), cabin, 'once');
  assert.equal(plain.visible, false);
  assert.equal(skin.children[0].geometry, skin.geometry, 'the lining is the skin, from inside');
  assert.equal(skin.children[0].material.side, THREE.BackSide);
  assert.equal(cabin.driver.visible, false);
  assert.deepEqual(cabin.sleeves.map(s => s.visible), [false, false], 'painted posts from outside');
  RC.fittedCabin.view(cabin, true);
  assert.deepEqual(cabin.sleeves.map(s => s.visible), [true, true], 'trimmed posts from the seat');
  assert.ok(cabin.sleeves[0].position.x < 0 && cabin.sleeves[1].position.x > 0, 'one each side');
  assert.equal(cabin.driver.visible, true);
  const eye = RC.fittedCabin.anchors.eye;
  assert.ok(Math.abs(eye.x) < 0.5 && eye.y > 0.3 && eye.y < 0.7, 'the eye is inside the car, under its roof');
});
