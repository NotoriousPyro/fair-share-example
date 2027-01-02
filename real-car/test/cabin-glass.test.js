'use strict';
/* The fitted dashboard lies behind the starter car's own windscreen. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the real shell and cockpit, with canvases that draw nothing */
function game() {
  const drawing = { addColorStop() {}, measureText: () => ({ width: 10 }) };
  const ctx = new Proxy({}, { get: (t, k) => k in t ? t[k] : k in drawing ? drawing[k] : () => drawing });
  const window = { RC: {}, console, atob, Image: function () {}, setTimeout: () => 0,
    document: { createElement: () => ({ getContext: () => ctx }) } };
  const context = vm.createContext(Object.assign(window, { window }));
  for (const name of ['vendor/three.min', 'assets/models', 'models/starter-body', 'models/starter-detail', 'models/sedan', 'models/cockpit',
    'models/cabin-materials', 'models/cabin-trim', 'models/fitted-cabin']) {
    loadScript.run((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
  }
  return context;
}

test('the glass of the car the camera sits in is drawn after all other glass', () => {
  const context = game();
  const { RC, THREE } = context;
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models/vehicle-glass.js'), 'utf8'), context);
  const model = new THREE.Group(), skin = new THREE.MeshStandardMaterial();
  RC.models.vehicleGlass.apply(skin, 'atlas');
  const glazed = new THREE.Mesh(new THREE.BoxGeometry(), skin);
  model.add(glazed);
  const cabin = RC.fittedCabin.fit(model);
  const others = () => model.children.filter(o => o !== glazed);
  RC.fittedCabin.view(cabin, true);
  assert.strictEqual(glazed.renderOrder, 1);
  assert.ok(others().every(o => o.renderOrder === 0), 'only the glazed skin');
  RC.fittedCabin.view(cabin, false);
  assert.strictEqual(glazed.renderOrder, 0, 'sorted by distance again from outside');
});

test('no part of the dash comes out through the windscreen', () => {
  const { RC, THREE } = game();
  for (const model of Object.values(RC.assets.models)) model.tex = null;
  const car = RC.models.sedan();
  let glass;
  car.traverse(o => { if (o.isMesh && o.name === 'body') glass = o; });
  const model = glass.parent.parent;
  glass.material.side = THREE.DoubleSide;       /* met from inside */
  RC.fittedCabin.fit(model);
  car.updateMatrixWorld(true);
  const dash = model.getObjectByName('cockpit-dashboard'), point = new THREE.Vector3();
  const forward = new THREE.Vector3(0, 0, -1).transformDirection(model.matrixWorld);
  let tried = 0;
  const outside = [];
  dash.traverse(o => {
    if (!o.isMesh) return;
    const at = o.geometry.attributes.position;
    for (let i = 0; i < at.count; i += 5) {
      const local = model.worldToLocal(point.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld));
      /* below the glass is the cowl, which hides what is under it */
      if (local.y < 0.26) continue;
      tried++;
      const hit = new THREE.Raycaster(model.localToWorld(local.clone()), forward).intersectObject(glass, false);
      if (!hit.length) outside.push(local.toArray().map(v => v.toFixed(2)).join(' '));
    }
  });
  /* pressed under the glass at its corners, it still fills the middle:
     no way under the cowl into the engine bay */
  for (const x of [-0.3, 0, 0.3]) {
    const from = model.localToWorld(new THREE.Vector3(x, 0.6, -0.9));
    const down = new THREE.Vector3(0, -1, 0).transformDirection(model.matrixWorld);
    dash.traverse(o => { if (o.isMesh) { o.raycast = THREE.Mesh.prototype.raycast; o.material.side = THREE.DoubleSide; } });
    const hit = new THREE.Raycaster(from, down).intersectObject(dash, true)[0];
    assert.ok(hit && model.worldToLocal(hit.point).y > 0.23, 'the top is low at ' + x);
  }
  assert.ok(tried > 100, 'looked at ' + tried);
  assert.deepEqual(outside.slice(0, 5), [], outside.length + ' of ' + tried + ' points are out in the open');
});

test('the dashboard screen says D for a CVT and counts the gears otherwise', () => {
  const { RC, THREE } = game();
  const dash = RC.models.cockpit.dashboard(), said = [];
  new THREE.Group().add(dash);
  /* the screen's own canvas: note what is written on it */
  RC.car = { state: { gear: 1 } };
  dash.userData.updateGauges(5, 2000, 0);
  dash.traverse(o => {
    const map = o.material && o.material.map;
    if (map && map.image && map.image.getContext) map.image.getContext().fillText = t => said.push(t);
  });
  RC.car.state.cvt = true;
  dash.userData.updateGauges(6, 2000, 0);
  assert.ok(said.includes('D'), said.join());
  RC.car.state.cvt = false;
  RC.car.state.gear = 3;
  dash.userData.updateGauges(8, 2000, 0);
  assert.ok(said.includes(3), said.join());
});
