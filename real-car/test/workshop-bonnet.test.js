'use strict';
const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function game() {
  const window = { RC: {} };
  const context = vm.createContext(Object.assign(window, { window, console }));
  for (const file of ['js/vendor/three.min', 'js/models/workshop-engine', 'js/models/workshop-hood']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file + '.js'), 'utf8')
      .replace(/^/, file.includes('vendor') ? 'var module, exports, define;\n' : ''), context);
  }
  return context;
}

/* a car as its body and its one bonnet, cowl at z = -1 and nose at z = -2 */
function car(THREE) {
  const model = new THREE.Group(), pivot = new THREE.Group();
  pivot.position.set(0, 0.2, -1);
  const skin = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.02, 1, 4, 1, 6).translate(0, 0.2, -1.5),
    new THREE.MeshBasicMaterial());
  skin.position.copy(pivot.position).negate();
  pivot.add(skin);
  model.add(pivot);
  return { model, pivot };
}

test('the bonnet lifts over its engine and shuts again, leaving the car as it was', () => {
  const context = game(), { RC, THREE } = context;
  const { model, pivot } = car(THREE);
  RC.car = { panels: () => ({ hood: { pivot } }) };
  RC.workshopHood.update(2, model, true, { turbo: true });
  assert.ok(pivot.rotation.x > 0.8, 'open');
  const bay = model.getObjectByName('engine-bay');
  assert.ok(RC.workshopHood.anchor('turbo') && RC.workshopHood.anchor('cooling'));
  assert.ok(!RC.workshopHood.anchor('intercooler'), 'only what is fitted');
  const box = new THREE.Box3().setFromObject(bay);
  assert.ok(box.max.y < 0.21 && box.min.z > -2.02 && box.max.x < 0.66, 'it fits under the shut bonnet');
  RC.workshopHood.update(2, model, false, {});
  assert.equal(pivot.rotation.x, 0);
  assert.equal(pivot.children.length, 1);
  assert.equal(model.children.length, 1);
});

test('a bonnet that was torn off stays off', () => {
  const context = game(), { RC, THREE } = context;
  const { model, pivot } = car(THREE);
  pivot.visible = false;
  RC.car = { panels: () => ({ hood: { pivot } }) };
  RC.workshopHood.update(2, model, true, {});
  assert.ok(model.getObjectByName('engine-bay'));
  RC.workshopHood.close();
  assert.equal(pivot.visible, false);
  assert.equal(model.children.length, 1);
});
