'use strict';
/* node --test real-car/test/ — everybody sits where the car's own cabin puts
 * them: js/models/cabin-occupants.js. */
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
  /* index.html's own order for these parts, starter-detail included */
  for (const name of ['vendor/three.min', 'assets/models', 'models/starter-body', 'models/starter-detail',
    'models/sedan', 'models/cockpit', 'models/cabin-materials', 'models/cabin-trim', 'models/fitted-cabin',
    'models/road-cars', 'models/street-variants', 'models/vehicle-access', 'models/sedan-parts',
    'models/vehicles', 'models/emergency-seats', 'models/firetruck-cabin',
    'models/fleet-cabins', 'models/cabin-occupants']) {
    loadScript.run((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
  }
  context.RC.car = { state: { gear: 1, cvt: false, handbrake: false } };
  return context;
}

function roadCar(RC, kind) {
  const root = RC.models.vehicles[kind](0x8c3a3a);
  RC.models.sedanParts.attachRoad(root);
  return root;
}

test('a road car is fitted lazily, once, and given back', () => {
  const { RC } = game();
  const occ = RC.models.cabinOccupants;
  const root = roadCar(RC, 'sedan');
  assert.strictEqual(occ.of(root), null, 'lazy');
  const rec = occ.fit(root);
  assert.ok(rec, 'fits');
  assert.strictEqual(occ.fit(root), rec, 'fits once');
  assert.strictEqual(occ.of(root), rec);
  assert.ok(RC.models.fleetCabins.of(root), 'the family cabin is really fitted');
  assert.strictEqual(rec.fitted.driver, null, 'no first-person body in a ghost');
  occ.dispose(root);
  assert.strictEqual(occ.of(root), null);
  assert.strictEqual(RC.models.fleetCabins.of(root), null, 'the cabin is given back');
});

test('the driver and the front passenger sit on the cabin\'s own anchors', () => {
  const { RC, THREE } = game();
  const occ = RC.models.cabinOccupants;
  const root = roadCar(RC, 'sedan');
  const rec = occ.fit(root);
  const a = rec.fitted.anchors;
  /* the driver's eye is the cabin's own anchor, carried into the root's frame */
  const eye = occ.eye(root, 0);
  rec.model.updateWorldMatrix(true, true);
  root.updateWorldMatrix(true, false);
  const expected = root.worldToLocal(rec.model.localToWorld(
    new THREE.Vector3(a.eye.x, a.eye.y, a.eye.z)));
  assert.ok(Math.abs(eye.x - expected.x) < 1e-6 && Math.abs(eye.y - expected.y) < 1e-6 &&
    Math.abs(eye.z - expected.z) < 1e-6, 'driver eye is the anchor: ' + JSON.stringify(eye));
  /* the front passenger's eye is shifted across to his own seat */
  const pass = occ.eye(root, 1);
  assert.ok(pass.x > eye.x, 'the passenger sits to the right of the driver');
  assert.ok(Math.abs(pass.y - eye.y) < 1e-6, 'at the same height');
  /* the places pose a figure with sit(): cushion, frame, rim, pedals */
  const driver = occ.place(root, 0);
  assert.ok(driver && driver.frame && driver.point && driver.rim && driver.pedals,
    'driver place has cushion, rim and pedals');
  assert.strictEqual(driver.frame, rec.model);
  assert.ok(Math.abs(driver.point.x - a.seat.x) < 1e-9 &&
    Math.abs(driver.point.y - a.seat.y) < 1e-9, 'the cushion is the seat anchor');
  const passenger = occ.place(root, 1);
  assert.ok(passenger && passenger.point && !passenger.rim, 'passenger has a cushion, no wheel');
  /* the passenger sits on the cushion the car draws, not on a guessed offset */
  let drawn = null;
  rec.fitted.group.traverse(o => {
    if (o.name === 'cockpit-seat' && o.position.x > 0) {
      const box = new THREE.Box3().setFromObject(o);
      drawn = rec.model.worldToLocal(box.getCenter(new THREE.Vector3()));
    }
  });
  assert.ok(drawn, 'the car draws a passenger seat');
  assert.ok(Math.abs(passenger.point.x - drawn.x) < 1e-6 &&
    Math.abs(passenger.point.z - drawn.z) < 1e-6,
    'the passenger cushion is the drawn one: ' + JSON.stringify(passenger.point));
});

test('the rear seats come from the bench the car really draws', () => {
  const { RC } = game();
  const occ = RC.models.cabinOccupants;
  const root = roadCar(RC, 'sedan');       /* the sedan draws a rear bench */
  occ.fit(root);
  const front = occ.eye(root, 1);
  const left = occ.eye(root, 2), right = occ.eye(root, 3);
  assert.ok(left && right, 'the sedan has rear anchors');
  assert.ok(left.z > front.z + 0.4, 'the rear seats are behind the front: ' + left.z + ' vs ' + front.z);
  assert.ok(left.x < right.x, 'rear left is left of rear right');
});

test('emergency rear passengers use the seats and exits their compartments draw', () => {
  const { RC, THREE } = game();
  const occ = RC.models.cabinOccupants;
  for (const kind of ['ambulance', 'firetruck']) {
    const root = roadCar(RC, kind), rec = occ.fit(root);
    rec.model.updateWorldMatrix(true, true);
    const front = occ.eye(root, 1), left = occ.eye(root, 2), right = occ.eye(root, 3);
    assert.ok(left && right, kind + ' has two real rear eyes');
    assert.ok(left.z > front.z + 0.5, kind + ' rear row is behind the front row');
    const placed = occ.place(root, 2);
    assert.ok(placed && placed.pedals, kind + ' has a body and foot anchor');
    assert.ok(placed.pedals.z < placed.point.z, kind + ' feet are ahead of the cushion');
    const anchor = rec.model.getObjectByName('emergency-seat-2');
    assert.ok(anchor, kind + ' draws the cushion anchor');
    assert.ok(placed.frame === anchor, kind + ' body uses the cushion frame');
    const cushion = placed.frame.localToWorld(placed.point.clone());
    rec.model.worldToLocal(cushion);
    const drawn = rec.model.worldToLocal(anchor.getWorldPosition(new THREE.Vector3()));
    assert.ok(cushion.distanceTo(drawn) < 1e-6, kind + ' body uses the drawn cushion');
    const eye = rec.model.worldToLocal(anchor.getObjectByName('emergency-eye').getWorldPosition(new THREE.Vector3()));
    const rootEye = rec.model.localToWorld(eye);
    root.worldToLocal(rootEye);
    assert.ok(Math.hypot(rootEye.x - left.x, rootEye.y - left.y, rootEye.z - left.z) < 1e-6,
      kind + ' camera uses the drawn eye');
    const exit = occ.access(root, 2);
    assert.ok(exit && exit.sill && exit.approach, kind + ' has its own boarding and exit anchors');
    if (kind === 'ambulance') {
      assert.ok(left.x === right.x && left.x < -0.5, 'attendants share the left bench, clear of the cot');
      assert.ok(left.z < right.z && left.z > 0.1 && right.z < 2.3, 'both places fit the bench');
      const behind = new THREE.Box3().setFromObject(rec.model.getObjectByName('ambulance-bulkhead')).max.z;
      const half = 0.23;   /* of a cushion, along the van */
      assert.ok(rec.model.getObjectByName('emergency-seat-2').position.z - half > behind,
        'the front attendant sits behind the cab bulkhead, not in it: ' + behind);
      assert.ok(Math.abs(left.yaw - Math.PI / 2) < 1e-6 && left.yaw === right.yaw &&
        Math.abs(placed.frame.rotation.y + Math.PI / 2) < 1e-6,
      'attendant bodies and cameras face across the compartment');
      assert.ok(rec.model.getObjectByName('ambulance-attendant-seats'));
      assert.ok(rec.model.getObjectByName('ambulance-equipment'), 'the right equipment bay is drawn');
      assert.strictEqual(rec.emergency.drawsCompartment, true, 'this fit owns the compartment geometry');
      assert.ok(exit.approach.z > 2.5 && exit.sill.x < 0, 'attendants leave by the left rear door');
    } else {
      assert.ok(left.z < -1.3 && left.z > -2, 'crew eyes stay inside the raised cab');
      assert.ok(left.x < right.x && Math.abs(left.x) > 0.65, 'crew looks past the front seats');
      assert.ok(left.y > front.y && left.y < 2.42, 'the raised rear row sees over the front row');
      assert.ok(left.yaw < -0.2 && right.yaw > 0.2 && Math.abs(placed.frame.rotation.y + left.yaw) < 1e-6,
        'each crew seat looks out past the front occupant, with body and camera yaw opposed');
      assert.ok(rec.model.getObjectByName('firetruck-crew-seats'));
      assert.ok(exit.approach.z < -1, 'crew leaves by the rear cab door');
    }
  }
});

test('attendant anchors share a mission compartment without duplicate fittings', () => {
  const { RC, THREE } = game();
  const root = roadCar(RC, 'ambulance'), model = root.getObjectByName('body').parent;
  const doorway = new THREE.Group();
  doorway.name = 'patient-doorway';
  model.add(doorway);
  const rec = RC.models.cabinOccupants.fit(root);
  assert.ok(RC.models.cabinOccupants.eye(root, 2), 'the mission bench still has an eye anchor');
  assert.strictEqual(rec.emergency.drawsCompartment, false, 'the mission keeps ownership on a later dock');
  assert.strictEqual(rec.model.getObjectByName('ambulance-equipment'), undefined,
    'the mission equipment is not drawn twice');
  let meshes = 0;
  rec.emergency.group.traverse(o => { if (o.isMesh) meshes++; });
  assert.strictEqual(meshes, 0, 'the mission bench and floor are not drawn twice');
});

test('the van seats two behind, in front of its load', () => {
  const { RC, THREE } = game();
  const occ = RC.models.cabinOccupants;
  const van = roadCar(RC, 'van');
  const rec = occ.fit(van);
  const left = occ.place(van, 2), right = occ.place(van, 3);
  assert.ok(Math.abs(left.point.x + right.point.x) < 1e-6 && left.point.x < 0,
    'the bench is in the middle of the van');
  rec.model.updateWorldMatrix(true, true);
  const at = name => rec.model.worldToLocal(new THREE.Box3()
    .setFromObject(rec.fitted.group.getObjectByName(name)).getCenter(new THREE.Vector3()));
  assert.ok(at('cargo-bulkhead').z > at('van-rear-seat-back').z, 'the load is behind the seat');
  assert.ok(left.pedals.z < left.point.z && left.pedals.z > occ.place(van, 1).point.z,
    'feet are between the rows');
});

test('the starter car seats all four alike, one\'s own or a friend\'s', () => {
  const { RC, THREE } = game();
  const occ = RC.models.cabinOccupants;
  const friend = RC.models.sedan({});
  assert.ok(occ.fit(friend));
  /* one's own: car.js has already fitted the cockpit into the packed sedan */
  const own = new THREE.Group();
  own.name = 'player-car';
  const packed = RC.models.sedan({});
  const model = RC.models.sedanParts.attach(packed).doorLeft.parent;
  const fitted = RC.fittedCabin.fit(model);
  own.add(packed);
  assert.strictEqual(occ.fit(own).fitted, fitted, 'no second set of seats');
  for (const seat of [1, 2, 3]) {
    const a = occ.eye(friend, seat), b = occ.eye(own, seat);
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-6, 'seat ' + seat);
  }
  const rear = RC.models.sedanParts.rear;
  assert.strictEqual(occ.place(own, 2).point.x, -rear.x);
  assert.strictEqual(occ.place(own, 3).point.y, rear.y);
});

test('the door to board by follows the seat', () => {
  const { RC } = game();
  const occ = RC.models.cabinOccupants;
  assert.strictEqual(occ.side(0), 1);
  assert.strictEqual(occ.side(1), 1);
  assert.strictEqual(occ.side(2), -1);
  assert.strictEqual(occ.side(3), 1);
});

test('a car with no cabin has no anchors', () => {
  const { RC, THREE } = game();
  const occ = RC.models.cabinOccupants;
  const bare = new THREE.Group();
  assert.strictEqual(occ.fit(bare), null);
  assert.strictEqual(occ.eye(bare, 1), null);
  assert.strictEqual(occ.place(bare, 0), null);
});
