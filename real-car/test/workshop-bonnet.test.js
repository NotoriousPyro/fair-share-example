'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const loadScript = require('./helpers/load-script.js');

function game() {
  const window = { RC: {} };
  const context = vm.createContext(Object.assign(window, { window, console }));
  for (const file of ['js/vendor/three.min', 'js/models/workshop-engine-detail', 'js/models/workshop-engine',
    'js/models/workshop-cooling', 'js/models/workshop-oil-cooler',
    'js/models/workshop-upgrades', 'js/models/workshop-hood']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file + '.js'), 'utf8')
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
  assert.ok(RC.workshopHood.anchor('intercooler'), 'the empty mounts have a place to look at');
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

test('no crash dent goes on the cabin or engine seen through a hole', () => {
  const context = game(), { RC, THREE } = context;
  /* only its fittings are wanted, not the sedan's painted skins */
  RC.models.sedan = () => new THREE.Group();
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models/sedan-parts.js'), 'utf8'), context);
  const cabin = RC.models.sedanParts.cabin({ name: 'van', userData: { size: new THREE.Vector3(2, 2, 4.5) } });
  for (const name of ['sedan-interior', 'engine-block']) {
    assert.ok(cabin.getObjectByName(name).userData.noDent, name);
  }
});

test('the coolers in the nose are faced from in front, through a window cut in the skin', () => {
  const context = game(), { RC, THREE } = context;
  const { model, pivot } = car(THREE);
  RC.car = { panels: () => ({ hood: { pivot } }) };
  const windows = [];
  RC.models.cutaway = { open: (root, takes, planes) => { windows.push(planes); return () => {}; } };
  RC.workshopHood.update(2, model, true, {}, 'radiator');
  const radiator = RC.workshopHood.selection('radiator');
  assert.ok(radiator, 'the radiator has selection bounds');
  assert.ok(radiator.face.z < -0.9,
    'its visible side faces the nose, not the sky: ' + radiator.face.toArray().map(v => v.toFixed(2)));
  assert.equal(windows.length, 1, 'a window is cut in the nose ahead of it');
  const cooler = RC.workshopHood.selection('oilcooler');
  assert.ok(cooler, 'the oil cooler has selection bounds, offset mount included');
  assert.ok(Math.abs(cooler.face.y) < 0.5,
    'the oil cooler shows a side, not its top: ' + cooler.face.toArray().map(v => v.toFixed(2)));
  RC.workshopHood.close();
});

test('the bay walls stay inside a nose that is rounded off', () => {
  const context = game(), { RC, THREE } = context;
  const { model, pivot } = car(THREE);
  /* narrower and lower towards the nose, as a real bonnet */
  const at = pivot.children[0].geometry.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const t = Math.max(0, (-1.5 - at.getZ(i)) / 0.5);
    at.setX(i, at.getX(i) * (1 - 0.4 * t));
    at.setY(i, at.getY(i) - 0.15 * t * Math.abs(at.getX(i)));
  }
  RC.car = { panels: () => ({ hood: { pivot } }) };
  RC.workshopHood.update(2, model, true, {});
  const walls = model.getObjectByName('bay-paint').geometry.attributes.position;
  const floor = new THREE.Box3().setFromObject(model.getObjectByName('engine-bay')).min.y;
  for (let i = 0; i < walls.count; i++) {
    /* the floor lies too deep to be seen past the nose */
    if (walls.getZ(i) < -1.9 && walls.getY(i) > floor + 0.1) assert.ok(Math.abs(walls.getX(i)) < 0.46, 'out at ' + walls.getX(i));
  }
});

test('a small cooler is not looked at from inside the bumper', () => {
  const { RC } = game();
  const window = { RC };
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/workshop-focus.js'), 'utf8'), vm.createContext(Object.assign(window, { window })));
  const small = [{ f: 2, s: 0, u: 0.3 }, { f: 2.05, s: 0.1, u: 0.36 }].map(p => [p.f, p.s, p.u]);
  const seen = RC.workshopFocus.part(small, [1, 0, 0]);
  for (let k = 0; k < 3; k++) assert.ok(seen.max[k] - seen.min[k] >= 0.55 - 1e-9, 'axis ' + k);
  /* a wide one already fills the view and is framed as it is */
  const wide = RC.workshopFocus.part([[2, -0.45, 0.3], [2.05, 0.45, 0.6]], [1, 0, 0]);
  assert.ok(wide.max[0] - wide.min[0] < 0.2, 'no padding in front of a radiator');
});
