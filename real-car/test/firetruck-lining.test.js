'use strict';
/* The fire engine's cab is lined inside: from the rear crew seats the sides
 * below the glass, the pillars, the roof and the bulkheads are solid, the
 * side windows stay open, and the door cut takes the lining's slice above
 * y 1 with the door while the lower lining stays with the body. Rays are
 * cast with the body's own single-sided material, as a passenger's machine
 * sees it, so the outer skin never answers from inside. */
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/* one context for the whole file: the modules and their shared geometry are
 * immutable fixtures, and every case builds its own fire engine from them
 * (materials are made per call, so nothing a case changes leaks into the
 * next) */
let shared = null;
function game() {
  if (shared) return shared;
  const drawing = { addColorStop() {}, measureText: () => ({ width: 10 }) };
  const ctx = new Proxy({}, { get: (target, key) => key in target ? target[key] :
    key in drawing ? drawing[key] : () => drawing });
  const window = { RC: { models: {}, core: { weak: false } }, console, atob, Image: function () {},
    setTimeout: () => 0, document: { createElement: () => ({ getContext: () => ctx }) } };
  const context = vm.createContext(Object.assign(window, { window }));
  for (const name of ['vendor/three.min', 'assets/models', 'models/starter-body', 'models/starter-detail', 'models/sedan', 'models/cockpit',
    'models/emergency-seats', 'models/firetruck-cabin',
    'models/cabin-materials', 'models/cabin-trim', 'models/fitted-cabin', 'models/road-cars',
    'models/street-variants', 'models/vehicle-access', 'models/sedan-parts', 'models/vehicles',
    'models/fleet-cabins', 'models/cabin-occupants', 'models/characters', 'models/drive-by-arm', 'vehicle-entry']) {
    vm.runInContext((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
  }
  context.RC.car = { state: { gear: 1, cvt: false, handbrake: false, steer: 0 } };
  return shared = context;
}

function truck(RC, THREE) {
  const root = RC.models.vehicles.firetruck();
  assert.equal(root.name, 'fire-truck');
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  let body = null;
  root.traverse(o => { if (!body && o.isMesh && o.name === 'body') body = o; });
  assert.ok(body, 'fire engine has a body mesh');
  assert.equal(body.material.side, THREE.FrontSide, 'the body keeps its own single side');
  const rec = RC.models.cabinOccupants.fit(root);
  assert.ok(rec && rec.emergency, 'the crew seats are fitted');
  root.updateMatrixWorld(true);
  /* the crew eyes and the body share the root frame at the origin */
  const eyes = [2, 3].map(seat => {
    const eye = RC.models.cabinOccupants.eye(root, seat);
    assert.ok(eye, 'seat ' + seat + ' has an eye');
    return { seat: seat, side: seat === 2 ? -1 : 1,
      at: new THREE.Vector3(eye.x, eye.y, eye.z),
      model: body.worldToLocal(new THREE.Vector3(eye.x, eye.y, eye.z)) };
  });
  return { root: root, body: body, eyes: eyes };
}

/* a ray in the root frame (the root stands at the origin), against the body */
function cast(body, THREE, from, to) {
  const dir = to.clone().sub(from);
  const far = dir.length();
  const ray = new THREE.Raycaster(from, dir.normalize(), 0, far * 2);
  return ray.intersectObject(body, false);
}

test('the crew seats look at lined sides, not through them', () => {
  const { RC, THREE } = game();
  const { body, eyes } = truck(RC, THREE);
  for (const eye of eyes) {
    /* down and out at the panel below the belt line, beside the seat */
    const target = eye.model.clone().setX(eye.side * 1.0).setY(1.1);
    const hits = cast(body, THREE, eye.at, body.localToWorld(target));
    assert.ok(hits.length, 'seat ' + eye.seat + ': the side answers from inside');
    assert.ok(hits[0].distance < 1.2, 'seat ' + eye.seat + ': the panel is at the cab side');
    const x = Math.abs(hits[0].point.x);
    assert.ok(x > 0.95 && x < 1.06, 'seat ' + eye.seat + ': the lining answers, not the outer skin (' + x + ')');
  }
});

test('the roof is closed over the crew seats', () => {
  const { RC, THREE } = game();
  const { body, eyes } = truck(RC, THREE);
  for (const eye of eyes) {
    const hits = cast(body, THREE, eye.at, eye.at.clone().add(new THREE.Vector3(0, 1, 0)));
    assert.ok(hits.length, 'seat ' + eye.seat + ': the roof answers from inside');
    assert.ok(hits[0].distance < 0.6, 'seat ' + eye.seat + ': the headliner is just overhead');
  }
});

test('the bulkheads close the front and the rear of the cab', () => {
  const { RC, THREE } = game();
  const { body, eyes } = truck(RC, THREE);
  for (const eye of eyes) {
    const front = cast(body, THREE, eye.at, body.localToWorld(new THREE.Vector3(0, 1.1, -3.09)));
    assert.ok(front.length, 'seat ' + eye.seat + ': the bulkhead under the windscreen answers');
    assert.ok(front[0].distance < 2.2, 'seat ' + eye.seat + ': the front bulkhead is ahead');
    const rear = cast(body, THREE, eye.at, body.localToWorld(new THREE.Vector3(0, 2.3, -1.31)));
    assert.ok(rear.length, 'seat ' + eye.seat + ': the rear wall answers above the pump bulkhead');
    assert.ok(rear[0].distance < 1.2, 'seat ' + eye.seat + ': the rear wall is behind');
  }
});

test('the side windows stay open', () => {
  const { RC, THREE } = game();
  const { body, eyes } = truck(RC, THREE);
  for (const eye of eyes) {
    /* through the middle of the rear side window, above the belt line */
    const target = body.localToWorld(new THREE.Vector3(eye.side * 1.06, 1.8, -1.77));
    const hits = cast(body, THREE, eye.at, target);
    assert.equal(hits.length, 0, 'seat ' + eye.seat + ': the window is still see-through');
  }
});

test('the door cut takes the lining above y 1 and leaves the lower lining', () => {
  const { RC, THREE } = game();
  const { root, body } = truck(RC, THREE);
  const pivots = RC.models.sedanParts.attachRoad(root);
  assert.ok(pivots && pivots.doorLeft && pivots.doorRight, 'the fire engine has door pivots');
  function vertices(mesh) {
    const out = [];
    mesh.traverse(o => {
      if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
      const p = o.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) out.push([p.getX(i), p.getY(i), p.getZ(i)]);
    });
    return out;
  }
  const inBox = (v, x0, x1, y0, y1, z0, z1) =>
    Math.abs(v[0]) > x0 && Math.abs(v[0]) < x1 && v[1] > y0 && v[1] < y1 && v[2] > z0 && v[2] < z1;
  for (const name of ['doorLeft', 'doorRight']) {
    const door = vertices(pivots[name]);
    assert.ok(door.some(v => inBox(v, 0.96, 1.05, 1.05, 1.40, -2.85, -2.25)),
      name + ': the lining slice above y 1 swings with the door');
  }
  const shell = vertices(body);
  assert.ok(shell.some(v => inBox(v, 0.96, 1.05, 0.80, 0.99, -2.85, -2.25)),
    'the lower lining stays with the body inside the door opening');
});
