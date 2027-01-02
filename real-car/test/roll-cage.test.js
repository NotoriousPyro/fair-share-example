'use strict';
/* node --test real-car/test/ — a roll cage is shaped round the car's own
 * shell, posts, door frames and seats: js/models/roll-cage.js. */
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
    'models/fleet-cabins', 'models/cabin-occupants', 'models/roll-cage']) {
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

/* distance from a point to a bar's centre line */
function toBar(p, bar) {
  const ab = bar.b.clone().sub(bar.a), ap = p.clone().sub(bar.a);
  const t = Math.max(0, Math.min(1, ap.dot(ab) / ab.lengthSq()));
  return p.distanceTo(bar.a.clone().addScaledVector(ab, t));
}

/* points along every bar, ends included */
function samples(rec, step) {
  const out = [];
  for (const bar of rec.bars) {
    const n = Math.max(2, Math.ceil(bar.a.distanceTo(bar.b) / (step || 0.05)));
    for (let i = 0; i <= n; i++) out.push({ p: bar.a.clone().lerp(bar.b, i / n), bar });
  }
  return out;
}

/* every bar stays inside the shell it was measured from, and clear of heads.
 * Inside the door aperture the shell has a hole, so the bound there is the
 * closed door's own skin, not the shell behind the opening. */
function checkInside(RC, THREE, root, rec) {
  const b = rec.bounds, ap = b.aperture;
  root.updateWorldMatrix(true, true);
  const skin = {};
  for (const [name, side] of [['doorLeft', -1], ['doorRight', 1]]) {
    const door = root.getObjectByName(name);
    if (!door) continue;
    const box = new THREE.Box3().setFromObject(door);
    skin[side] = side < 0 ? -box.min.x : box.max.x;
  }
  for (const { p, bar } of samples(rec)) {
    assert.ok(p.y <= b.roofY(p.z) - 0.005, bar.part + ' over the roof at ' + p.toArray().map(v => v.toFixed(2)));
    assert.ok(p.y >= b.floorY(p.z) - 0.03, bar.part + ' under the floor at ' + p.toArray().map(v => v.toFixed(2)));
    const side = p.x < 0 ? -1 : 1;
    if (p.z > ap.front - 0.02 && p.z < ap.back + 0.02 && skin[side]) {
      assert.ok(Math.abs(p.x) <= skin[side] + 0.02,
        bar.part + ' through the door skin at ' + p.toArray().map(v => v.toFixed(2)));
    } else {
      assert.ok(Math.abs(p.x) <= b.sideX(p.z, p.y - 0.12, p.y + 0.12) + 0.02,
        bar.part + ' through the side at ' + p.toArray().map(v => v.toFixed(2)));
    }
  }
  for (const eye of b.eyes) {
    if (!eye) continue;
    for (const bar of rec.bars) {
      assert.ok(toBar(eye, bar) >= 0.15 - 1e-9,
        bar.part + ' through a head at ' + eye.toArray().map(v => v.toFixed(2)) +
        ' (bar ' + bar.a.toArray().map(v => v.toFixed(2)) + ' -> ' + bar.b.toArray().map(v => v.toFixed(2)) + ')');
    }
  }
}

/* no padding hangs in front of an occupant's face */
function checkPads(rec) {
  for (const pad of rec.pads || []) {
    for (const eye of rec.bounds.eyes) {
      if (!eye) continue;
      const ab = pad.b.clone().sub(pad.a), ap = eye.clone().sub(pad.a);
      const t = Math.max(0, Math.min(1, ap.dot(ab) / Math.max(ab.lengthSq(), 1e-9)));
      const at = pad.a.clone().addScaledVector(ab, t);
      if (at.z < eye.z - 0.05 && Math.abs(at.x - eye.x) < 0.35) {
        assert.ok(eye.distanceTo(at) >= 0.3,
          'padding in a face at ' + eye.toArray().map(v => v.toFixed(2)));
      }
    }
  }
}

test('only an eligible cabin takes a cage, and asking fits nothing', () => {
  const { RC, THREE } = game();
  const cage = RC.models.rollCage;
  const coupe = roadCar(RC, 'coupe');
  assert.strictEqual(cage.eligible(coupe), true, 'a coupe is eligible');
  assert.strictEqual(cage.eligible(roadCar(RC, 'sedan')), true, 'a sedan is eligible');
  assert.strictEqual(cage.eligible(roadCar(RC, 'hatch')), true, 'a hatch is eligible');
  assert.strictEqual(cage.eligible(roadCar(RC, 'estate')), true, 'an estate is eligible');
  assert.strictEqual(cage.eligible(roadCar(RC, 'van')), false, 'a van carries no cage');
  assert.strictEqual(cage.eligible(roadCar(RC, 'ambulance')), false, 'an ambulance carries no cage');
  assert.strictEqual(cage.eligible(roadCar(RC, 'firetruck')), false, 'a fire engine carries no cage');
  assert.strictEqual(cage.eligible(new THREE.Group()), false, 'a bare group is not a car');
  assert.strictEqual(cage.eligible(null), false);
  const friend = RC.models.sedan({});
  assert.strictEqual(cage.eligible(friend), true, 'the starter car is eligible');
  /* asking changed nothing: no cabin fitted, no cage in the tree */
  assert.strictEqual(RC.models.fleetCabins.of(coupe), null, 'eligible fits no cabin');
  assert.strictEqual(RC.models.cabinOccupants.of(coupe), null, 'eligible fits no occupants');
  assert.strictEqual(coupe.getObjectByName('roll-cage'), undefined, 'no cage appeared');
  assert.strictEqual(cage.of(coupe), null);
});

test('a rear hoop stands behind the front seats, inside the shell, clear of heads', () => {
  const { RC, THREE } = game();
  const cage = RC.models.rollCage;
  const root = RC.models.sedan({});
  const rec = cage.fit(root);
  assert.ok(rec, 'the hoop fits');
  assert.strictEqual(cage.fit(root), rec, 'fits once');
  assert.strictEqual(cage.of(root), rec);
  assert.strictEqual(rec.full, false);
  const group = rec.model.getObjectByName('roll-cage');
  assert.ok(group, 'the cage hangs on the car model');
  for (const part of ['cage-hoop', 'cage-feet', 'cage-joints', 'cage-padding']) {
    assert.ok(group.getObjectByName(part), part + ' is built');
  }
  for (const part of ['cage-front', 'cage-roof', 'cage-doors', 'cage-braces']) {
    assert.strictEqual(group.getObjectByName(part), undefined, part + ' waits for the full cage');
  }
  /* the hoop stands behind the front seat backs */
  const frontZ = Math.max(rec.bounds.cushions[0].z, rec.bounds.cushions[1].z);
  assert.ok(rec.bounds.hoopZ > frontZ + 0.4, 'hoop behind the front seats: ' + rec.bounds.hoopZ + ' vs ' + frontZ);
  /* foot plates under both legs */
  const feet = group.getObjectByName('cage-feet');
  let plates = 0;
  feet.traverse(o => { if (o.isMesh) plates++; });
  assert.ok(plates >= 1, 'foot plates are drawn');
  checkInside(RC, THREE, root, rec);
  checkPads(rec);
  assert.ok((rec.pads || []).length > 0, 'the hoop keeps its padding');
});

test('a complete cage follows the posts, the roof and the door frames', () => {
  const { RC, THREE } = game();
  const cage = RC.models.rollCage;
  const root = roadCar(RC, 'coupe');
  const rec = cage.fit(root, { full: true });
  assert.ok(rec && rec.full, 'the full cage fits');
  const group = rec.model.getObjectByName('roll-cage');
  for (const part of ['cage-hoop', 'cage-feet', 'cage-joints', 'cage-padding',
    'cage-front', 'cage-roof', 'cage-doors', 'cage-braces']) {
    assert.ok(group.getObjectByName(part), part + ' is built');
  }
  const b = rec.bounds, post = b.post;
  /* the front bars hide inside the windscreen post's own silhouette */
  for (const { p, bar } of samples(rec)) {
    if (bar.part !== 'cage-front') continue;
    if (p.y < post.foot.y) continue;              /* below the post: the sill mount */
    /* distance from the post line, in the x/z plane at this height */
    const t = (p.y - post.foot.y) / (post.head.y - post.foot.y);
    const px = post.foot.x + (post.head.x - post.foot.x) * t;
    const pz = post.foot.z + (post.head.z - post.foot.z) * t;
    const off = Math.hypot(Math.abs(p.x) - px, p.z - pz);
    assert.ok(off <= post.radius + 0.025, 'front bar off the post by ' + off.toFixed(3) +
      ' at ' + p.toArray().map(v => v.toFixed(2)));
  }
  /* nothing crosses the glass the driver looks through */
  for (const { p, bar } of samples(rec)) {
    if (p.z <= post.foot.z + 0.02 || p.z >= post.head.z - 0.02) continue;
    if (p.y <= b.beltY || p.y >= post.head.y - 0.02) continue;
    const t = (p.y - post.foot.y) / (post.head.y - post.foot.y);
    const px = post.foot.x + (post.head.x - post.foot.x) * t;
    assert.ok(Math.abs(p.x) >= px - post.radius - 0.025,
      bar.part + ' crosses the windscreen at ' + p.toArray().map(v => v.toFixed(2)));
  }
  /* door bars mount inside the door frame, on the sill below and the header above */
  const ap = b.aperture;
  for (const bar of rec.bars) {
    if (bar.part !== 'cage-doors') continue;
    for (const p of [bar.a, bar.b]) {
      assert.ok(p.z > ap.front && p.z < ap.back, 'door bar outside the frame z: ' + p.z.toFixed(2));
      assert.ok(p.y <= b.beltY + 1e-9, 'door bar across the side window: ' + p.y.toFixed(2));
      assert.ok(p.y > ap.sill - 0.02 && p.y < ap.header + 0.02, 'door bar outside the frame y: ' + p.y.toFixed(2));
    }
  }
  checkInside(RC, THREE, root, rec);
  checkPads(rec);
});

test('the starter car takes the same cage round its own cockpit', () => {
  const { RC, THREE } = game();
  const cage = RC.models.rollCage;
  const friend = RC.models.sedan({});
  const rec = cage.fit(friend, { full: true });
  assert.ok(rec, 'the starter takes a full cage');
  assert.ok(rec.model.getObjectByName('roll-cage'), 'hung on the packed model');
  assert.strictEqual(rec.bounds.eyes.filter(Boolean).length, 4, 'all four seats measured');
  checkInside(RC, THREE, friend, rec);
  checkPads(rec);
  /* the front bars follow the starter's own windscreen post */
  const post = rec.bounds.post;
  assert.ok(post && post.radius > 0, 'the starter post is measured');
  for (const { p, bar } of samples(rec)) {
    if (bar.part !== 'cage-front' || p.y < post.foot.y) continue;
    const t = (p.y - post.foot.y) / (post.head.y - post.foot.y);
    const px = post.foot.x + (post.head.x - post.foot.x) * t;
    const pz = post.foot.z + (post.head.z - post.foot.z) * t;
    assert.ok(Math.hypot(Math.abs(p.x) - px, p.z - pz) <= post.radius + 0.025,
      'starter front bar off the post at ' + p.toArray().map(v => v.toFixed(2)));
  }
});

test('the distance view is one shared draw, and disposal gives the car back', () => {
  const { RC } = game();
  const cage = RC.models.rollCage;
  const a = roadCar(RC, 'coupe'), b = roadCar(RC, 'coupe');
  const ra = cage.fit(a, { full: true }), rb = cage.fit(b, { full: true });
  assert.ok(ra && rb);
  let farMeshes = 0;
  ra.farGroup.traverse(o => { if (o.isMesh) farMeshes++; });
  assert.strictEqual(farMeshes, 1, 'the far view is a single draw');
  const geoA = ra.farGroup.children[0].geometry, geoB = rb.farGroup.children[0].geometry;
  assert.strictEqual(geoA, geoB, 'cars of a kind share the far geometry');
  cage.view(a, true);
  assert.strictEqual(ra.group.visible, false, 'near view hidden');
  assert.strictEqual(ra.farGroup.visible, true, 'far view shown');
  cage.view(a, false);
  assert.strictEqual(ra.group.visible, true, 'near view restored');
  assert.strictEqual(ra.farGroup.visible, false);
  /* disposal: both views gone, the record forgotten, the shared geometry kept */
  cage.dispose(a);
  assert.strictEqual(cage.of(a), null);
  assert.strictEqual(ra.model.getObjectByName('roll-cage'), undefined, 'the cage is off the car');
  assert.strictEqual(ra.model.getObjectByName('roll-cage-far'), undefined, 'the far view is off too');
  assert.ok(geoA.attributes.position.count > 0, 'the shared far geometry survives');
  assert.strictEqual(rb.farGroup.children[0].geometry, geoA, 'the other car keeps it');
  /* and it fits again cleanly */
  const again = cage.fit(a, { full: true });
  assert.ok(again && again !== ra, 'fits again after disposal');
  cage.dispose(a);
  cage.dispose(b);
});

test('stock cars never grow a cage on their own', () => {
  const { RC } = game();
  const root = roadCar(RC, 'coupe');
  RC.models.cabinOccupants.fit(root);       /* what traffic does anyway */
  assert.strictEqual(RC.models.rollCage.of(root), null, 'no cage without a request');
  assert.strictEqual(root.getObjectByName('roll-cage'), undefined);
  const friend = RC.models.sedan({});
  RC.models.cabinOccupants.fit(friend);
  assert.strictEqual(RC.models.rollCage.of(friend), null, 'the starter stays stock too');
});

test('a car parked at an angle with its door open gets the same cage as one stood straight', () => {
  const { RC } = game();
  const cage = RC.models.rollCage;
  for (const make of [() => roadCar(RC, 'coupe'), () => RC.models.sedan({})]) {
    const straight = cage.fit(make(), { full: true });
    const parked = make();
    parked.position.set(40, 0, -12);
    parked.rotation.y = 0.8;
    const door = parked.getObjectByName('doorLeft');
    if (door) door.rotation.y = 1;
    const rec = cage.fit(parked, { full: true });
    if (door) assert.strictEqual(door.rotation.y, 1, 'the door is left as it was');
    assert.strictEqual(rec.bars.length, straight.bars.length);
    rec.bars.forEach((bar, i) => {
      for (const end of ['a', 'b']) {
        assert.ok(bar[end].distanceTo(straight.bars[i][end]) < 0.01,
          bar.part + ' moved by ' + bar[end].distanceTo(straight.bars[i][end]).toFixed(3));
      }
    });
  }
});
