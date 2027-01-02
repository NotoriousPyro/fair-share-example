'use strict';
/* The van's load space is closed: an opaque floor pan and lined sides
 * below the belt line, around the real window and door openings, so the
 * seats no longer look straight through the floor and the side panels,
 * and the van reads solid through a neighbouring car's window. The pan
 * top lies under the soles of the driver planted at the pedals anchor,
 * and the wheel houses clear his feet and the cargo fittings. */
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/* one context for the whole file: the modules and their shared geometry are
 * immutable fixtures, and every case builds its own van from them (materials
 * are made per call, so nothing a case changes leaks into the next) */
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
    'models/cabin-materials', 'models/cabin-trim', 'models/fitted-cabin', 'models/road-cars',
    'models/street-variants', 'models/vehicle-access', 'models/sedan-parts', 'models/vehicles',
    'models/fleet-cabins', 'models/cabin-occupants', 'models/characters', 'models/drive-by-arm', 'vehicle-entry']) {
    vm.runInContext((name.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
      fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), context);
  }
  context.RC.car = { state: { gear: 1, cvt: false, handbrake: false, steer: 0 } };
  return shared = context;
}

function van(RC, THREE) {
  const root = RC.models.vehicles.van();
  root.updateMatrixWorld(true);
  let body = null;
  root.traverse(o => { if (!body && o.isMesh && o.name === 'body') body = o; });
  assert.ok(body, 'van has a body mesh');
  body.material.side = THREE.DoubleSide;       /* met from inside */
  return { root, body };
}

/* a ray inside the load space, against the body shell only */
function hit(body, THREE, from, dir) {
  const ray = new THREE.Raycaster(new THREE.Vector3(...from), new THREE.Vector3(...dir).normalize());
  const hits = ray.intersectObject(body, false);
  return hits.length ? hits[0] : null;
}

/* the up-facing floor face under a point: the skin's own underbody closure
 * at y 0.2 faces down, so only the fitted pan answers with its face up */
function floorTop(body, THREE, x, z) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 0.45, z), new THREE.Vector3(0, -1, 0));
  const up = ray.intersectObject(body, false).find(h => h.face.normal.y > 0.5);
  return up ? up.point.y : null;
}

/* the highest floor under a point as met from inside: every face counts,
 * because from the seats the skin is met from behind (van() above). The
 * first hit casting down is the highest surface, whatever way it faces */
function highestFloor(body, THREE, x, z) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 0.45, z), new THREE.Vector3(0, -1, 0));
  const hits = ray.intersectObject(body, false);
  return hits.length ? hits[0].point.y : null;
}

/* the lowest face over a point, casting up from under the car: the floor
 * still closes over the road */
function lowestFloor(body, THREE, x, z) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, -0.3, z), new THREE.Vector3(0, 1, 0));
  const hits = ray.intersectObject(body, false);
  return hits.length ? hits[0].point.y : null;
}

test('the floor closes the load space under the seats and the cargo bed', () => {
  const { RC, THREE } = game();
  const { body } = van(RC, THREE);
  for (const z of [-1.2, -0.5, 0.5, 2.0]) {
    for (const x of [-0.75, -0.4, 0, 0.4, 0.75]) {
      if (z === -1.2 && Math.abs(x) > 0.5) continue;   /* the footwell is narrower */
      const top = floorTop(body, THREE, x, z);
      assert.ok(top !== null, 'no up-facing floor under x ' + x + ' z ' + z);
      assert.ok(top > 0.10 && top < 0.30,
        'floor height under x ' + x + ' z ' + z + ': ' + top);
    }
  }
});

test('the sides are lined below the belt line, front to rear', () => {
  const { RC, THREE } = game();
  const { body } = van(RC, THREE);
  for (const z of [-1.2, 0.5, 1.5]) {
    for (const side of [-1, 1]) {
      const h = hit(body, THREE, [side * 0.65, 0.85, z], [side, 0, 0]);
      assert.ok(h, 'no lining at side ' + side + ' z ' + z);
      const x = Math.abs(h.point.x);
      assert.ok(x > 0.75 && x < 0.90,
        'lining face at side ' + side + ' z ' + z + ': ' + x);
    }
  }
});

test('the door takes its slice of the lining and the sill keeps the rest', () => {
  const { RC, THREE } = game();
  const { root, body } = van(RC, THREE);
  RC.models.sedanParts.attachRoad(root);
  root.updateMatrixWorld(true);
  const door = root.getObjectByName('doorLeft');
  assert.ok(door, 'van has a door pivot');
  let panel = null;
  door.traverse(o => { if (!panel && o.isMesh && o.name === 'body') panel = o; });
  assert.ok(panel, 'door panel mesh');
  function inBox(g, want) {
    const at = g.attributes.position;
    for (let i = 0; i < at.count; i++) {
      if (want(Math.abs(at.getX(i)), at.getY(i), at.getZ(i))) return true;
    }
    return false;
  }
  /* above the sill cut the lining is cut out with the door panel */
  assert.ok(inBox(panel.geometry, (x, y, z) =>
    x > 0.78 && x < 0.87 && y > 0.34 && y < 1.01 && z > -0.91 && z < 0.22),
  'door panel carries its slice of the lining');
  /* below the cut the sill lining stays with the shell */
  assert.ok(inBox(body.geometry, (x, y, z) =>
    x > 0.78 && x < 0.87 && y > 0.14 && y < 0.36 && z > -0.91 && z < 0.22),
  'shell keeps the sill lining below the door cut');
});

test('the driver planted at the pedals rests his shoes on the pan, not through it', () => {
  const { RC, THREE } = game();
  const { root, body } = van(RC, THREE);
  RC.models.sedanParts.attachRoad(root);
  RC.models.cabinOccupants.fit(root);
  root.updateMatrixWorld(true);
  /* the player figure, built and posed like player.js showDriver does */
  const src = RC.models.characters.driver();
  let mesh = null;
  src.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
  assert.ok(mesh, 'the driver figure has a mesh');
  const made = RC.models.characters.skin(mesh, 'driver');
  made.pivot.position.y = -made.minY;
  const figure = new THREE.Group();
  figure.add(made.pivot);
  figure.scale.setScalar(1.68 / ((made.size && made.size.height) || 1.8));
  assert.ok(RC.models.driveByArm.seat(figure, made.rig, root, 0, null, null), 'the driver sits in the van');
  root.updateMatrixWorld(true);
  figure.updateMatrixWorld(true);
  const top = floorTop(body, THREE, 0, 0.5);
  assert.ok(top !== null, 'floor pan under the cabin');
  for (const side of ['L', 'R']) {
    const ankle = root.worldToLocal(made.rig['foot' + side].getWorldPosition(new THREE.Vector3()));
    /* the shoe hangs below the ankle: the pan top must lie under the sole,
       not cut through the shoe, and not leave the foot floating high */
    assert.ok(ankle.y - top > 0.05 && ankle.y - top < 0.16,
      'foot' + side + ' ankle at ' + ankle.y.toFixed(3) + ' over pan top ' + top.toFixed(3));
    /* and the foot stays behind the front wheel house, ahead of whose face
       only the toes reach */
    assert.ok(ankle.z > -1.20, 'foot' + side + ' ankle at z ' + ankle.z.toFixed(3) + ' clear of the wheel house');
  }
});

test('the floor met from inside under the feet is the pan, and it still closes from below', () => {
  const { RC, THREE } = game();
  const { root, body } = van(RC, THREE);       /* DoubleSide: met from inside */
  RC.models.sedanParts.attachRoad(root);
  RC.models.cabinOccupants.fit(root);
  root.updateMatrixWorld(true);
  /* the player figure, built and posed like player.js showDriver does */
  const src = RC.models.characters.driver();
  let mesh = null;
  src.traverse(o => { if (o.isMesh && !mesh) mesh = o; });
  assert.ok(mesh, 'the driver figure has a mesh');
  const made = RC.models.characters.skin(mesh, 'driver');
  made.pivot.position.y = -made.minY;
  const figure = new THREE.Group();
  figure.add(made.pivot);
  figure.scale.setScalar(1.68 / ((made.size && made.size.height) || 1.8));
  assert.ok(RC.models.driveByArm.seat(figure, made.rig, root, 0, null, null), 'the driver sits in the van');
  root.updateMatrixWorld(true);
  figure.updateMatrixWorld(true);
  for (const side of ['L', 'R']) {
    const ankle = root.worldToLocal(made.rig['foot' + side].getWorldPosition(new THREE.Vector3()));
    const top = highestFloor(body, THREE, ankle.x, ankle.z);
    assert.ok(top !== null, 'a floor under foot' + side);
    /* the pan top (0.16) is the floor met there, not the skin's underbody
       plate, which used to show above it and swallow the shoes */
    assert.ok(top > 0.10 && top < 0.18,
      'foot' + side + ' floor met from inside at ' + top.toFixed(3) + ': the pan top, not the underbody plate');
    /* the sole line: the ankle stays a shoe above the floor met there */
    assert.ok(ankle.y - top > 0.05 && ankle.y - top < 0.16,
      'foot' + side + ' ankle at ' + ankle.y.toFixed(3) + ' over floor ' + top.toFixed(3));
    /* and from below the floor still closes over the road */
    const low = lowestFloor(body, THREE, ankle.x, ankle.z);
    assert.ok(low !== null && low < 0.2,
      'foot' + side + ' floor closes from below at ' + (low === null ? 'nothing' : low.toFixed(3)));
  }
  /* the same pan line runs under the rear seat */
  for (const [x, z] of [[-0.4, 1.3], [0.4, 1.3], [0, 1.9]]) {
    const top = highestFloor(body, THREE, x, z);
    assert.ok(top !== null && top > 0.10 && top < 0.18,
      'rear floor at ' + x + ',' + z + ' met from inside at ' + (top === null ? 'nothing' : top.toFixed(3)));
    const low = lowestFloor(body, THREE, x, z);
    assert.ok(low !== null && low < 0.2,
      'rear floor at ' + x + ',' + z + ' closes from below at ' + (low === null ? 'nothing' : low.toFixed(3)));
  }
});
