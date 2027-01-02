'use strict';
/* Family cabins fitted to the real procedural road-car shells. */
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function game() {
  const drawing = { addColorStop() {}, measureText: () => ({ width: 10 }) };
  const ctx = new Proxy({}, { get: (target, key) => key in target ? target[key] :
    key in drawing ? drawing[key] : () => drawing });
  const window = { RC: { models: {}, core: { weak: false } }, console, atob, Image: function () {},
    setTimeout: () => 0, document: { createElement: () => ({ getContext: () => ctx }) } };
  const context = vm.createContext(Object.assign(window, { window }));
  for (const name of ['vendor/three.min', 'assets/models', 'models/starter-body', 'models/starter-detail', 'models/sedan', 'models/boost-dial', 'models/cockpit',
    'models/cabin-materials', 'models/cabin-trim', 'models/fitted-cabin', 'models/road-cars',
    'models/street-variants', 'models/vehicle-access', 'models/sedan-parts', 'models/vehicles',
    'models/emergency-seats', 'models/fleet-cabins']) {
    loadScript.run((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
  }
  context.RC.car = { state: { gear: 1, cvt: false, handbrake: false } };
  return context;
}

const KINDS = ['sedan', 'hatch', 'coupe', 'estate', 'cruiser', 'van', 'ambulance'];
function build(RC, kind) {
  const root = RC.models.vehicles[kind](0x8c3a3a);
  const body = root.getObjectByName('body');
  return { root, model: body.parent };
}

test('each family fits its own shell once and releases it cleanly', () => {
  const { RC, THREE } = game();
  const eyes = {};
  for (const kind of KINDS) {
    const { root, model } = build(RC, kind);
    RC.models.sedanParts.attachRoad(root);
    const door = model.getObjectByName('doorLeft');
    const hardware = door && door.getObjectByName('door-fittings');
    const original = hardware && hardware.geometry;
    assert.strictEqual(RC.models.fleetCabins.of(root), null, kind + ' is lazy');
    const cabin = RC.models.fleetCabins.fit(root);
    assert.ok(cabin, kind + ' fits');
    assert.strictEqual(RC.models.fleetCabins.fit(root), cabin, kind + ' fits once');
    assert.strictEqual(cabin.family, kind);
    assert.strictEqual(cabin.fitted.driver, null, 'the player is the only driver');
    assert.ok(model.getObjectByName('fleet-cabin-' + kind));
    assert.ok(model.getObjectByName('fleet-driver-eye'));
    const plain = model.getObjectByName('sedan-interior') || model.getObjectByName('cab-interior');
    if (plain) assert.strictEqual(plain.visible, false, kind + ' has no duplicate plain cab');
    const equipment = kind === 'sedan' ? 'sedan-rear-fitments' : kind + '-rear-fitments';
    if (kind === 'cruiser') assert.ok(model.getObjectByName('cruiser-radio') && model.getObjectByName('cruiser-partition'));
    else if (kind === 'ambulance') assert.ok(model.getObjectByName('ambulance-warning-controls') && model.getObjectByName('ambulance-bulkhead'));
    else if (kind === 'van') assert.ok(model.getObjectByName('van-cargo-fitments'));
    else assert.ok(model.getObjectByName(equipment), kind + ' equipment');
    eyes[kind] = cabin.fitted.anchors.eye.y;
    const mirror = model.getObjectByName('cockpit-mirror');
    assert.ok(mirror, kind + ' keeps a live mirror');
    const eye = cabin.fitted.anchors.eye, screen = model.userData.screen;
    const stalk = model.getObjectByName('cockpit-mirror-stalk');
    assert.ok(stalk, kind + ' keeps its mirror stalk');
    assert.strictEqual(stalk.parent, mirror.parent);
    const [foot, head] = screen.post;
    const glass = y => foot[2] + (y - foot[1]) * (head[2] - foot[2]) / (head[1] - foot[1]);
    const local = p => model.worldToLocal(mirror.parent.localToWorld(p.clone()));
    const at = local(mirror.position);
    assert.ok(Math.abs(at.z - glass(at.y) - 0.04) < 0.03, kind + ' mirror is just inside the windscreen');
    assert.ok(Math.abs((at.x - eye.x) / (eye.z - at.z) + eye.x / 0.70) < 1e-6, kind + ' looks mid-car');
    const top = local(new THREE.Vector3(0, 0.045, 0).applyMatrix4(
      (stalk.updateMatrix(), stalk.matrix)));
    assert.ok(Math.abs(top.z - glass(top.y)) < 1e-6, kind + ' stalk ends on the glass');

    /* an upright phone: 390 x 844, the view widened to 0.8 rad across */
    RC.camera = { camera: { aspect: 390 / 844, fov: 2 * Math.atan(Math.tan(0.4) * 844 / 390) * 180 / Math.PI },
      getMode: () => 'cockpit' };
    RC.models.fleetCabins.update(root, 0, { speed: 0, rpm: 800, odometer: 0 });
    const narrow = local(mirror.position), half = 0.285 / 2 * mirror.scale.x;
    assert.ok((narrow.x + half - eye.x) / (eye.z - narrow.z) < Math.tan(0.4), kind + ' mirror on screen');
    delete RC.camera;

    const state = { speed: 12, rpm: 1800, odometer: 345 };
    RC.models.fleetCabins.update(root, -0.4, state);
    assert.strictEqual(cabin.fitted.wheel.rotation.z, -0.4);
    const pos = new THREE.Vector3(), look = new THREE.Vector3(), up = new THREE.Vector3();
    root.position.set(10, 0.2, 20);
    root.rotation.y = 0.3;
    assert.strictEqual(RC.models.fleetCabins.target(root, pos, look, 0.2, -0.1, up), true);
    assert.ok(pos.distanceTo(cabin.eye.getWorldPosition(new THREE.Vector3())) < 1e-6);
    const driver = RC.models.fleetCabins.point(root, null, -1);
    const passenger = RC.models.fleetCabins.point(root, null, 1);
    const seat = cabin.fitted.anchors.seat, passengerSeat = cabin.fitted.anchors.passengerSeat;
    assert.ok(driver.distanceTo(new THREE.Vector3(seat.x, seat.y, seat.z)) < 1e-6);
    assert.ok(passenger.distanceTo(new THREE.Vector3(passengerSeat.x, passengerSeat.y, passengerSeat.z)) < 1e-6);
    for (const side of [-1, 1]) {
      const access = RC.models.vehicleAccess.get(root, side);
      const expected = RC.models.fleetCabins.point(root, root, side);
      assert.ok(access.seat.distanceTo(expected) < 1e-6, kind + ' door seat is transformed once');
      const placed = RC.models.fleetCabins.place(root);
      const rim = new THREE.Vector3(placed.rim.x, placed.rim.y, placed.rim.z);
      placed.frame.localToWorld(rim);
      root.worldToLocal(rim);
      assert.ok(access.rim.distanceTo(rim) < 1e-6, kind + ' door hands use the real rim');
    }

    RC.models.fleetCabins.dispose(root);
    assert.strictEqual(RC.models.fleetCabins.of(root), null);
    assert.strictEqual(model.getObjectByName('fleet-cabin-' + kind), undefined);
    assert.strictEqual(model.getObjectByName('fleet-driver-eye'), undefined);
    if (plain) assert.strictEqual(plain.visible, true, kind + ' plain cab restored');
    if (hardware) assert.strictEqual(hardware.geometry, original, kind + ' door hardware restored');
    assert.notStrictEqual(RC.models.fleetCabins.fit(root), cabin, kind + ' refits cleanly');
    RC.models.fleetCabins.dispose(root);
  }
  assert.ok(eyes.coupe < eyes.sedan, 'the sports car sits lower');
  assert.ok(eyes.van > eyes.sedan && eyes.ambulance > eyes.van, 'the tall cabs sit higher');
});

test('the fire engine door uses its real step and handhold on either side of a slope', () => {
  const { RC, THREE } = game();
  const root = RC.models.vehicles.firetruck();
  RC.models.sedanParts.attachRoad(root);
  root.position.set(0, 0.4, 0);
  root.rotation.z = 0.08;
  root.updateMatrixWorld(true);
  const heights = [];
  for (const side of [-1, 1]) {
    const access = RC.models.vehicleAccess.get(root, side);
    assert.ok(access.step && access.handhold);
    const model = root.getObjectByName('body').parent;
    const local = model.localToWorld(new THREE.Vector3(side, 0.42, -1.58));
    root.worldToLocal(local);
    assert.ok(access.step.distanceTo(local) < 1e-5, 'the real step is transformed once');
    const rail = model.localToWorld(new THREE.Vector3(side * 1.1, 1.45, -1.68));
    root.worldToLocal(rail);
    assert.ok(access.handhold.distanceTo(rail) < 1e-5, 'the real handhold is transformed once');
    const world = access.step.clone().applyMatrix4(root.matrixWorld);
    const expected = root.localToWorld(local.clone());
    assert.ok(world.distanceTo(expected) < 1e-5, 'the step follows the sloped body');
    heights.push(world.y);
  }
  assert.ok(Math.abs(heights[0] - heights[1]) > 0.1, 'the two sides meet different ground heights');
});

const COLUMN = 0.1;   /* m */
/* every ray of one test points along the model's own length, so it can only
   meet triangles that cross its column: a raycaster over those alone finds
   what one over the whole body finds, a hundred times sooner */
function columns(THREE, model, meshes) {
  const inverse = new THREE.Matrix4().copy(model.matrixWorld).invert(), cells = new Map();
  for (const mesh of meshes) {
    const toModel = inverse.clone().multiply(mesh.matrixWorld);
    assert.ok(toModel.determinant() > 0, 'a mirrored part would turn its triangles over');
    const { index, attributes: { position } } = mesh.geometry;
    for (let t = 0, n = (index || position).count; t + 2 < n; t += 3) {
      const corners = [0, 1, 2].map(k => new THREE.Vector3()
        .fromBufferAttribute(position, index ? index.getX(t + k) : t + k).applyMatrix4(toModel));
      const span = axis => [Math.min(...corners.map(c => c[axis])), Math.max(...corners.map(c => c[axis]))]
        .map(v => Math.floor(v / COLUMN));
      const [x0, x1] = span('x'), [y0, y1] = span('y');
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const key = x + ',' + y + ',' + mesh.material.uuid;
          if (!cells.has(key)) cells.set(key, { x, y, material: mesh.material, points: [] });
          for (const c of corners) cells.get(key).points.push(c.x, c.y, c.z);
        }
      }
    }
  }
  const byColumn = new Map();
  for (const { x, y, material, points } of cells.values()) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const part = new THREE.Mesh(geometry, material);
    part.matrixWorld.copy(model.matrixWorld);
    const key = x + ',' + y;
    byColumn.set(key, (byColumn.get(key) || []).concat(part));
  }
  return local => byColumn.get(Math.floor(local.x / COLUMN) + ',' + Math.floor(local.y / COLUMN)) || [];
}

test('upper dash, pad and demisters stay behind every real windscreen', () => {
  const { RC, THREE } = game();
  for (const kind of KINDS) {
    const { root, model } = build(RC, kind);
    RC.models.fleetCabins.fit(root);
    root.updateMatrixWorld(true);
    const glass = [];
    model.traverse(o => { if (o.isMesh && /^(body|body-paint)$/.test(o.name)) glass.push(o); });
    const dash = model.getObjectByName('cockpit-dashboard');
    const screen = model.userData.screen;
    /* Below the cowl the bonnet hides the lower panel; test the upper moulding. */
    const floor = Math.max(screen.samples[0][1] - 0.30, screen.post[0][1] - 0.05);
    const forward = new THREE.Vector3(0, 0, -1).transformDirection(model.matrixWorld);
    const ahead = columns(THREE, model, glass);
    const point = new THREE.Vector3(), outside = [];
    let tried = 0;
    dash.traverse(o => {
      if (!o.isMesh) return;
      const at = o.geometry.attributes.position;
      for (let i = 0; i < at.count; i += 10) {
        const local = model.worldToLocal(point.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld));
        if (local.y < floor) continue;
        tried++;
        const hit = new THREE.Raycaster(model.localToWorld(local.clone()), forward).intersectObjects(ahead(local), false);
        if (!hit.length) outside.push(local.toArray().map(v => v.toFixed(2)).join(' '));
      }
    });
    assert.ok(tried > 50, kind + ' upper dash sampled');
    assert.deepStrictEqual(outside.slice(0, 5), [], kind + ': ' + outside.length + ' of ' + tried + ' points outside');
    RC.models.fleetCabins.dispose(root);
  }
});

test('every dashboard sits behind its windscreen foot at a readable distance', () => {
  const { RC, THREE } = game();
  for (const kind of KINDS) {
    const { root, model } = build(RC, kind);
    const cabin = RC.models.fleetCabins.fit(root);
    root.updateMatrixWorld(true);
    const inverse = new THREE.Matrix4().copy(model.matrixWorld).invert();
    function bounds(name) {
      return new THREE.Box3().setFromObject(model.getObjectByName(name)).applyMatrix4(inverse);
    }
    const dash = bounds('cockpit-dashboard'), cluster = bounds('cockpit-cluster');
    const footZ = model.userData.screen.post[0][2], eyeZ = cabin.fitted.anchors.eye.z;
    assert.ok(dash.max.z >= footZ + 0.05,
      kind + ' dash is behind the windscreen foot: ' + dash.max.z + ' vs ' + footZ);
    assert.ok(eyeZ - cluster.max.z >= 0.62,
      kind + ' instruments are readable, not pressed against the eye: ' + (eyeZ - cluster.max.z));
    RC.models.fleetCabins.dispose(root);
  }
});
