/* Connection-driven movement before and during structural failure. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const root = path.join(__dirname, '..');
function context(names) {
  const game = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
  game.window = game.self = game;
  vm.createContext(game);
  names.forEach(name => {
    const file = path.join(root, 'js', name + '.js');
    const source = fs.readFileSync(file, 'utf8')
      .replace('return { carve: carve,', 'return { frameOf: frameOf, held: held, carve: carve,');
    loadScript(game, file, source);
  });
  return game;
}

function pure() {
  return context(['vendor/three.min', 'models/structural-deformation', 'models/roof-debris']);
}

function frame(count) {
  const { THREE } = pureGame;
  const f = { storeys: 2, storey: 3, bays: [], grid: {}, walls: [], sag: Array(count).fill(0),
    body: new THREE.Group() };
  const sides = [['x0', -1, 0], ['x1', 1, 0], ['z0', 0, -1], ['z1', 0, 1]];
  for (let i = 0; i < count; i++) {
    const bay = { i, j: 0, x0: i * 4, x1: i * 4 + 4, z0: 0, z1: 4,
      top: 2, walls: {}, upper: [{}, {}], fallen: false };
    for (let level = 0; level < 2; level++) for (const side of sides) {
      const alongZ = side[1] !== 0, at = bay[side[0]];
      const wall = { bay, level, side: side[0], nx: side[1], nz: side[2], taken: 0,
        holds: 1000, stress: 0, section: 1, broken: false,
        ax: alongZ ? at : bay.x0, az: alongZ ? bay.z0 : at,
        bx: alongZ ? at : bay.x1, bz: alongZ ? bay.z1 : at };
      if (level) bay.upper[level - 1][side[0]] = wall;
      else bay.walls[side[0]] = wall;
      f.walls.push(wall);
    }
    f.bays.push(bay);
    f.grid[i + ',0'] = bay;
  }
  return f;
}

const pureGame = pure();
const { THREE, RC } = pureGame;
const deformation = RC.models.structuralDeformation;

test('the field compresses and buckles damage but leaves an intact bay fixed', () => {
  const f = frame(2), wall = f.bays[0].walls.x0;
  wall.taken = 800;
  wall.stress = 0.85;
  wall.section = 0.55;
  f.sag[0] = 0.75;
  const out = new THREE.Vector3();
  deformation.sample(f, f.sag, 6, 3, 2, out);
  assert.ok(Math.abs(out.x - 6) < 1e-6 && Math.abs(out.y - 3) < 1e-6 && Math.abs(out.z - 2) < 1e-6,
    'the far bay does not move: ' + out.toArray());
  deformation.sample(f, f.sag, 0.1, 0.1, 2, out);
  assert.ok(Math.abs(out.x - 0.1) < 1e-6 && Math.abs(out.y - 0.1) < 1e-6 && Math.abs(out.z - 2) < 1e-6,
    'the foundation stays put');
  deformation.sample(f, f.sag, 0.1, 3, 2, out);
  assert.ok(out.y < 2.95, 'the loaded top compresses: ' + out.y);
  deformation.sample(f, f.sag, 0.1, 1.5, 2, out);
  assert.ok(Math.abs(out.x - 0.1) > 0.001, 'the pier bows sideways: ' + out.x);

  const whole = frame(1), before = deformation.delayAt(whole, 2, 3, 2);
  whole.bays[0].walls.x0.taken = 800;
  whole.bays[0].walls.x0.stress = 0.85;
  whole.sag[0] = 0.75;
  assert.ok(deformation.delayAt(whole, 2, 3, 2) > before, 'a worn connection answers later');
});

test('the free end of a span drops more than its surviving connection', () => {
  const f = frame(1), bay = f.bays[0], free = new THREE.Vector3(), held = new THREE.Vector3();
  bay.walls.x0.broken = true;
  f.sag[0] = 0.8;
  deformation.sample(f, f.sag, bay.x0, 3, 2, free);
  deformation.sample(f, f.sag, bay.x1, 3, 2, held);
  assert.ok(free.y < held.y, 'the supported edge stays higher: free ' + free.y + ', held ' + held.y);
});

test('a release hinge is on a surviving connection and delays are not shared', () => {
  const f = frame(1), bay = f.bays[0];
  bay.walls.x0.broken = true;
  f.sag[0] = 1;
  const first = deformation.connection(f, bay, 0, new THREE.Vector3(2, 3, 2));
  const second = deformation.connection(f, bay, 0, new THREE.Vector3(1, 3, 1));
  assert.ok(Math.abs(first.point.x - bay.x1) < 1e-6, 'the hinge is on the live x1 wall');
  assert.ok(Math.abs(first.axis.length() - 1) < 1e-6);
  assert.ok(first.preTip > 0 && first.preSag > 0, 'it sags before letting go');
  assert.notStrictEqual(first.delay, second.delay);
});

test('a fitted part gets the position, turn and stretch of the same field', () => {
  const f = frame(1), wall = f.bays[0].walls.x0;
  wall.taken = 800;
  wall.stress = 0.85;
  wall.section = 0.55;
  f.sag[0] = 0.8;
  const at = new THREE.Vector3(2, 3, 2), expected = new THREE.Vector3();
  const position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), scale = new THREE.Vector3();
  deformation.sample(f, f.sag, at.x, at.y, at.z, expected);
  const delay = deformation.attachment(f, f.sag, at, position, quaternion, scale);
  assert.ok(position.distanceTo(expected) < 1e-6);
  assert.ok(scale.y < 1, 'the fitting compresses with its column: ' + scale.y);
  assert.ok(1 - Math.abs(quaternion.w) > 1e-5, 'the fitting turns with the twist');
  assert.strictEqual(delay, deformation.delayAt(f, at.x, at.y, at.z));
});

function piece(row, col) {
  return { row, col, face: { i: 0, nx: 0, nz: 1 }, links: [], damage: 0,
    detached: false, removed: false, support: 1 };
}
function join(a, b) {
  const bond = { strength: 1, resistance: 1 };
  a.links.push({ other: b, bond });
  b.links.push({ other: a, bond });
  return bond;
}

test('bond support follows the remaining joints and eases into visible strain', () => {
  const a = piece(0, 0), b = piece(1, 0), c = piece(2, 0);
  const broken = join(a, b);
  join(b, c);
  const pieces = new Map([['a', a], ['b', b], ['c', c]]);
  deformation.measurePieces(pieces);
  assert.strictEqual(c.support, 1);
  broken.strength = 0;
  deformation.measurePieces(pieces);
  assert.strictEqual(b.support, 0, 'the broken bed joint carries nothing');
  assert.strictEqual(c.support, 0, 'the loss reaches the course above');
  assert.ok(b.seam > 0 && b.strain > 0, 'the open joint and load are visible');
  for (let i = 0; i < 90; i++) deformation.advancePiece(b, 1 / 60);
  assert.ok(b.poseStrain > 0 && b.poseSeam > 0, 'the piece moves into that strain over time');
  assert.ok(deformation.releaseDelay(b) >= 0 && deformation.releaseDelay(b) <= 0.55);
});

test('a hinged slab moves before release while its supported edge stays fixed', () => {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial()));
  g.position.y = 5;
  g.updateMatrixWorld(true);
  const fall = RC.roofDebris.piece(g, 0, 0.5);
  fall.hinge = new THREE.Vector3(-1, 5, 0);
  fall.hingeAxis = new THREE.Vector3(0, 0, -1);
  fall.preTip = 0.2;
  fall.preSag = 0.05;
  const localHinge = g.worldToLocal(fall.hinge.clone()), start = g.quaternion.clone();
  RC.roofDebris.step(fall, 0.25);
  assert.ok(g.quaternion.angleTo(start) > 0.001, 'the free edge starts tipping before the delay ends');
  g.updateMatrixWorld(true);
  const hingeNow = localHinge.clone().applyMatrix4(g.matrixWorld);
  assert.ok(hingeNow.distanceTo(fall.hinge) < 1e-5, 'the supported edge does not float: ' + hingeNow.toArray());
  RC.roofDebris.step(fall, 1);
  assert.ok(g.position.y < 5, 'it then drops under gravity');
  assert.strictEqual(RC.roofDebris.step(fall, 3), true);
  assert.ok(g.position.y < 0.5);
});

function exposed(top, broken) {
  const game = context(['vendor/three.min', 'models/exposed-room']);
  const neighbour = { top: 4, fallen: false };
  const bay = { i: 0, j: 0, x0: 0, x1: 4, z0: 0, z1: 4, top, fallen: false,
    walls: { x0: { broken: false } }, upper: [{ x0: { broken } }] };
  return game.RC.models.exposedRoom.create({ bays: [bay], next: (b, side) => side[0] === 'z1' ? neighbour : null,
    top: 20, base: 0.3, storey: 3, brick: '#8d8578', bare: false, real: false });
}

test('exposed rooms stop at the storeys and upper walls that still stand', () => {
  const partial = exposed(2, false), at = partial.geometry.attributes.position;
  let highest = -Infinity;
  for (let i = 0; i < at.count; i++) highest = Math.max(highest, at.getY(i));
  assert.ok(highest < 7, 'no floor is rebuilt above bay.top: ' + highest);
  const whole = exposed(2, false), broken = exposed(2, true);
  assert.ok(broken.geometry.attributes.position.count < whole.geometry.attributes.position.count,
    'a broken upper wall is not painted back in');
});

function integration() {
  const game = context(['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces',
    'models/buildings', 'models/structural-deformation', 'models/structural-parts', 'models/rubble-support', 'models/wall-courses', 'models/fractured-wall',
    'models/exposed-room', 'models/interior-damage', 'models/roof-debris', 'rotor-strike', 'world/building-registry', 'models/support-motion', 'building-damage']);
  const { RC, THREE } = game;
  RC.models.brokenPane = { create: () => {
    const pane = new THREE.Group();
    pane.userData = { hit: () => 0, dispose() {} };
    return pane;
  } };
  RC.car = { state: { pos: new THREE.Vector3(999, 0, 999) }, groundHeight: () => 0 };
  RC.core = { scene: new THREE.Scene() };
  return game;
}

test('the game loads the field before its users and a jet strike deforms only its own bay', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const moduleAt = html.indexOf('js/models/structural-deformation.js');
  assert.ok(moduleAt >= 0 && moduleAt < html.indexOf('js/models/fractured-wall.js') &&
    moduleAt < html.indexOf('js/building-damage.js'));
  const coursesAt = html.indexOf('js/models/wall-courses.js');
  assert.ok(coursesAt >= 0 && coursesAt < html.indexOf('js/models/fractured-wall.js') &&
    coursesAt < html.indexOf('js/building-damage.js'));
  const game = integration(), { RC, THREE } = game;
  const body = new THREE.Group();
  body.name = 'hospital';
  body.userData.size = { x: 60, z: 50, height: 24 };
  body.add(new THREE.Mesh(new THREE.BoxGeometry(60, 24, 50).translate(0, 12, 0),
    new THREE.MeshBasicMaterial()));
  RC.core.scene.add(body);
  let sampled = 0;
  const sample = RC.models.structuralDeformation.sample;
  RC.models.structuralDeformation.sample = function () { sampled++; return sample.apply(this, arguments); };
  RC.buildingDamage.rotor(body, new THREE.Vector3(-30.3, 10, 0), new THREE.Vector3(-1, 0, 0), 700000, 4.3);
  for (let i = 0; i < 120; i++) RC.buildingDamage.update(1 / 60);
  assert.ok(sampled > 0, 'the live damage path uses the shared field');
  const f = RC.buildingDamage.frameOf(body);
  assert.ok(f.bays.every(b => b.top === f.storeys), 'the local jet strike still leaves every floor standing');
});

test('a real collapse uses connection hinges, drops rigid sections and stops at intact bays', () => {
  const game = integration(), { RC, THREE } = game;
  const body = new THREE.Group();
  body.name = 'airportHangar';
  body.userData.size = { x: 40, z: 30, height: 12 };
  body.add(new THREE.Mesh(new THREE.BoxGeometry(40, 12, 30).translate(0, 6, 0),
    new THREE.MeshBasicMaterial()));
  RC.core.scene.add(body);
  const deformation = RC.models.structuralDeformation;
  let hinges = 0;
  const connection = deformation.connection;
  deformation.connection = function () { hinges++; return connection.apply(this, arguments); };
  const f = RC.buildingDamage.frameOf(body);
  RC.buildingDamage.blast(new THREE.Vector3(-21.5, 1.2, 0), 6, 600000);
  const shapes = new Map();
  for (let i = 0; i < 240; i++) {
    RC.buildingDamage.update(1 / 30);
    RC.core.scene.children.filter(o => o !== body).forEach(o => o.traverse(m => {
      if (!m.isMesh) return;
      const now = Array.from(m.geometry.attributes.position.array).join();
      if (!shapes.has(m.geometry)) shapes.set(m.geometry, now);
      else assert.strictEqual(now === shapes.get(m.geometry), true, 'a falling section keeps its shape');
    }));
  }
  assert.ok(shapes.size > 0, 'sections fell');
  assert.ok(hinges > 0, 'hinges ' + hinges);
  RC.core.scene.updateMatrixWorld(true);
  const squeezed = [];
  RC.core.scene.traverse(o => { if (o !== body && o.scale.y < 0.99) squeezed.push(o); });
  assert.strictEqual(squeezed.length, 0, 'what falls keeps its shape: nothing is flattened by scaling');
  assert.ok(f.bays.filter(b => b.i > 0).every(b => b.top === f.storeys), 'the rest of the hangar stands');
});

test('restoring while a collapse is being prepared leaves no falling scene or busy state', () => {
  const game = integration(), { RC, THREE } = game;
  const body = new THREE.Group();
  body.name = 'airportHangar';
  body.userData.size = { x: 40, z: 30, height: 12 };
  body.add(new THREE.Mesh(new THREE.BoxGeometry(40, 12, 30).translate(0, 6, 0),
    new THREE.MeshBasicMaterial()));
  RC.core.scene.add(body);
  RC.buildingRestoration = { touch() {}, update() {}, clear() {} };
  let clock = 0, prepared = 0;
  game.performance = { now: () => clock };
  const sheets = RC.roofDebris.sheets;
  RC.roofDebris.sheets = function () { prepared++; clock += 5; return sheets.apply(this, arguments); };
  RC.buildingDamage.blast(new THREE.Vector3(-21.5, 1.2, 0), 6, 600000);
  for (let i = 0; i < 30 && !prepared; i++) RC.buildingDamage.update(1 / 30);
  assert.ok(prepared > 0, 'the collapse reached its preparation');
  assert.ok(RC.buildingDamage.restore(body), 'the damaged building can be restored');
  assert.ok(!RC.buildingDamage.busy(body), 'nothing is still falling');
  assert.strictEqual(RC.core.scene.children.length, 1, 'scene children: ' + RC.core.scene.children.map(o => o.name || o.type).join());
  assert.strictEqual(RC.core.scene.children[0], body, 'only the restored building remains');
});

/* how high the roof is drawn, over each five metres of the building */
function roof(RC, THREE, body) {
  const high = new Map(), v = new THREE.Vector3();
  RC.core.scene.updateMatrixWorld(true);
  body.traverse(o => {
    if (!o.isMesh || !o.visible || o.userData.ruin) return;
    const at = o.geometry.attributes.position;
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld);
      const key = Math.round(v.x / 5) * 5 + ',' + Math.round(v.z / 5) * 5;
      if (v.y > 10 && !(high.get(key) >= v.y)) high.set(key, v.y);
    }
  });
  return high;
}

/* hit again once it hangs, and while it is still on its way there */
[[200, 300], [15, 330]].forEach(([second, frames]) => test('a sagging roof never jumps back up, hit again at frame ' + second, () => {
  const game = integration(), { RC, THREE } = game;
  /* slow frames: each does only a little of the work */
  let clock = 0;
  game.performance = { now: () => (clock += 0.5) };
  const body = new THREE.Group();
  body.name = 'airportHangar';
  body.userData.size = { x: 40, z: 30, height: 12 };
  body.add(new THREE.Mesh(new THREE.BoxGeometry(40, 12, 30, 20, 6, 15).translate(0, 6, 0),
    new THREE.MeshBasicMaterial()));
  RC.core.scene.add(body);
  RC.buildingDamage.blast(new THREE.Vector3(-21.5, 1.2, 0), 6, 600000);
  const low = roof(RC, THREE, body);
  for (let i = 0; i < frames; i++) {
    RC.buildingDamage.update(1 / 30);
    if (i === second) RC.buildingDamage.blast(new THREE.Vector3(-21.5, 1.2, 8), 6, 600000);
    for (const [at, y] of roof(RC, THREE, body)) {
      assert.ok(!(y > low.get(at) + 0.01), 'frame ' + i + ' at ' + at + ': up from ' + low.get(at) + ' to ' + y);
      low.set(at, Math.min(y, low.get(at) || y));
    }
  }
  assert.ok(Math.min(...low.values()) < 11.9, 'the roof did sag');
}));

test('hits that keep coming do not hold a break off', () => {
  const game = integration(), { RC, THREE } = game;
  let clock = 0;
  game.performance = { now: () => (clock += 0.5) };
  const body = new THREE.Group();
  body.name = 'airportHangar';
  body.userData.size = { x: 40, z: 30, height: 12 };
  body.add(new THREE.Mesh(new THREE.BoxGeometry(40, 12, 30, 20, 6, 15).translate(0, 6, 0),
    new THREE.MeshBasicMaterial()));
  RC.core.scene.add(body);
  const hit = i => RC.buildingDamage.blast(new THREE.Vector3(-21.5, 1.2, [0, 8, -8][i % 3]), 6, 600000);
  hit(0);
  let broke = 0;
  for (let i = 1; i < 600 && !broke; i++) {
    if (i % 20 === 0 && i <= 480) hit(i / 20);
    RC.buildingDamage.update(1 / 30);
    if (RC.core.scene.children.length > 1) broke = i;        /* the pieces are out */
  }
  assert.ok(broke && broke < 400, 'broke at frame ' + broke);
});

[15, 200].forEach(second => test('a tear while a wall is bent never lets the bend go, torn at frame ' + second, () => {
  const game = integration(), { RC, THREE } = game;
  let clock = 0;
  game.performance = { now: () => (clock += 0.5) };
  const body = new THREE.Group();
  body.name = 'airportHangar';
  body.userData.size = { x: 40, z: 30, height: 12 };
  /* several meshes, so a cut of them takes more than one frame */
  for (const x of [-15, -5, 5, 15]) {
    body.add(new THREE.Mesh(new THREE.BoxGeometry(10, 12, 30, 5, 6, 15).translate(x, 6, 0),
      new THREE.MeshBasicMaterial()));
  }
  RC.core.scene.add(body);
  RC.homes = { list: [] };
  RC.buildingDamage.blast(new THREE.Vector3(-21.5, 1.2, 0), 6, 600000);
  const low = roof(RC, THREE, body);
  let tore = false;
  for (let i = 0; i < 300; i++) {
    RC.buildingDamage.update(1 / 30);
    if (i === second) {
      RC.buildingDamage.rotor(body, new THREE.Vector3(-20.3, 5, 8), new THREE.Vector3(-1, 0, 0), 700000, 4.3);
      tore = RC.buildingDamage.frameOf(body).notches.length > 0;
    }
    for (const [at, y] of roof(RC, THREE, body)) {
      assert.ok(!(y > low.get(at) + 0.01), 'frame ' + i + ' at ' + at + ': up from ' + low.get(at) + ' to ' + y);
      low.set(at, Math.min(y, low.get(at) || y));
    }
  }
  assert.ok(tore, 'the second blow tore the wall');
}));

test('a wall already bent keeps its bend when its mesh is struck meanwhile', () => {
  const game = integration(), { RC, THREE } = game;
  let clock = 0;
  game.performance = { now: () => (clock += 0.5) };
  const body = new THREE.Group();
  body.name = 'airportHangar';
  body.userData.size = { x: 40, z: 30, height: 12 };
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(40, 12, 30, 20, 6, 15).translate(0, 6, 0),
    new THREE.MeshBasicMaterial());
  body.add(mesh);
  RC.core.scene.add(body);
  RC.homes = { list: [] };
  RC.buildingDamage.blast(new THREE.Vector3(-21.5, 1.2, 0), 6, 600000);
  const f = RC.buildingDamage.frameOf(body);
  let rec = null;
  for (let i = 0; i < 900 && !rec; i++) {
    RC.buildingDamage.update(1 / 30);
    const r = f.kept.get(mesh);
    if (r && mesh.geometry === r.geo) rec = r;
  }
  assert.strictEqual(!!rec, true, 'the wall bent and shows its bent copy');
  const bent = mesh.geometry.uuid;
  /* struck meanwhile, as a fractured wall prepares: the mesh shows a new shape */
  const struck = rec.base.clone();
  RC.buildingDamage.straight(body, function () { mesh.geometry = struck; });
  assert.strictEqual(mesh.geometry.uuid, bent, 'the bent copy stays up until a fresh one is ready');
  const after = f.kept.get(mesh);
  assert.strictEqual(!!after, true, 'the bend record is kept');
  assert.strictEqual(after && after.base.uuid, struck.uuid, 'the fresh copy is made from what it shows now');
});

test('what has bent stays bent when loads move away or another support goes', () => {
  const f = frame(1), wall = f.bays[0].walls.x0, out = new THREE.Vector3();
  const points = [];
  for (const x of [0.1, 1, 2, 3]) for (const z of [0.1, 2]) points.push([x, 3, z]);
  const drops = () => points.map(p => p[1] - deformation.sample(f, f.sag, p[0], p[1], p[2], out).y);
  const bows = () => Math.abs(deformation.sample(f, f.sag, 0.1, 1.5, 2, out).x - 0.1);
  const never = (before, what) => drops().forEach((d, i) =>
    assert.ok(d >= before[i] - 1e-6, what + ' lifted ' + points[i] + ' by ' + (before[i] - d)));
  Object.assign(wall, { taken: 800, stress: 0.9, section: 0.5 });
  f.sag = [0.8];
  let was = drops();
  const bowed = bows();
  Object.assign(wall, { taken: 0, stress: 0.1, section: 1 });
  f.sag = [0.8];
  never(was, 'shedding the load');
  assert.ok(bows() >= bowed - 1e-6, 'the pier straightened');
  was = drops();
  wall.broken = true;                  /* from an arch to a cantilever */
  f.sag = [0.9];
  never(was, 'losing a wall');
  was = drops();
  f.bays[0].walls.x1.broken = true;
  f.sag = [1];
  never(was, 'losing the opposite wall');
});

test('the mirrored blow drops the mirrored side', () => {
  const tilt = side => {
    const f = frame(1), out = new THREE.Vector3();
    f.bays[0].walls[side].broken = true;
    f.sag = [0.8];
    return [0.1, 3.9].map(x => 3 - deformation.sample(f, f.sag, x, 3, 2, out).y);
  };
  const left = tilt('x0'), right = tilt('x1');
  assert.ok(left[0] > left[1] + 0.1 && right[1] > right[0] + 0.1, left + ' / ' + right);
});

test('one wall alone holds no bay up, unless a frame carries it', () => {
  const { RC, THREE } = integration();
  const held = (name, broken, neighbours) => {
    const bay = { i: 0, j: 0, top: 1, upper: [], walls: {} };
    for (const k of ['x0', 'x1', 'z0', 'z1']) bay.walls[k] = { broken: broken.includes(k) };
    const grid = { '0,0': bay };
    for (const [k, at] of [['x1', '1,0'], ['z1', '0,1']]) {
      if (!neighbours.includes(k)) continue;
      delete bay.walls[k];
      grid[at] = { top: 1, walls: {}, upper: [] };
    }
    const body = new THREE.Group();
    body.name = name;
    return RC.buildingDamage.held({ body, grid }, bay, 0);
  };
  assert.strictEqual(held('shop', ['x1', 'z0', 'z1'], []), false, 'a shed on its last wall');
  assert.strictEqual(held('shop', ['x1', 'z1'], []), true, 'two walls of a corner');
  assert.strictEqual(held('shop', ['x0'], ['x1', 'z1']), true, 'a corner bay its neighbours hold');
  assert.strictEqual(held('hospital', ['x1', 'z0', 'z1'], []), true, 'a column frame');
});

test('rooms put on after a building has bent are bent with it', () => {
  const game = integration(), { RC, THREE } = game;
  const box = () => new THREE.Mesh(new THREE.BoxGeometry(40, 12, 30, 20, 6, 15).translate(0, 6, 0),
    new THREE.MeshBasicMaterial());
  const body = new THREE.Group();
  body.name = 'airportHangar';
  body.userData.size = { x: 40, z: 30, height: 12 };
  body.add(box());
  RC.core.scene.add(body);
  RC.homes = { list: [] };
  RC.buildingDamage.blast(new THREE.Vector3(-21.5, 1.2, 0), 6, 600000);
  for (let i = 0; i < 300; i++) RC.buildingDamage.update(1 / 30);
  const rooms = box(), whole = rooms.geometry;
  rooms.name = 'distant-rooms';
  body.add(rooms);
  for (let i = 0; i < 300; i++) RC.buildingDamage.update(1 / 30);
  assert.notStrictEqual(rooms.geometry, whole);
});

test('a section held along one side swings about it under its weight until the joint gives', () => {
  const { RC, THREE } = integration();
  const deformation = RC.models.structuralDeformation;
  const lone = frame(1), at = { x: 3, y: 3, z: 2 };
  for (const name of ['x1', 'z0', 'z1']) lone.bays[0].walls[name].broken = true;
  const hinge = deformation.connection(lone, lone.bays[0], 0, at);
  assert.strictEqual(hinge.point.x, lone.bays[0].x0);
  assert.ok(hinge.pull > 0);
  const delay = deformation.swing(hinge, 0, at.y);
  assert.ok(delay > 0.2 && delay < 1, 'delay ' + delay);
  assert.ok(deformation.swing(hinge, 2, at.y) < delay, 'one already moving breaks sooner');
  const held = deformation.connection(frame(1), frame(1).bays[0], 0, at);
  assert.strictEqual(held.pull, 0, 'held on both sides it does not swing');

  const g = new THREE.Group();
  g.position.set(at.x, at.y, at.z);
  g.add(new THREE.Mesh(new THREE.BoxGeometry(2, 0.2, 2)));
  const s = RC.roofDebris.piece(g, 0, delay);
  Object.assign(s, { hinge: hinge.point, hingeAxis: hinge.axis, pull: hinge.pull, spin0: 0, drift: { x: 0, z: 0 } });
  const drop = t => { RC.roofDebris.step(s, t); return at.y - g.position.y; };
  const half = drop(delay / 2), end = drop(delay - 0.001);
  assert.ok(half > 0 && end > 3 * half, 'it gathers speed: ' + half + ' then ' + end);
  assert.ok(Math.abs(g.position.distanceTo(hinge.point) - Math.hypot(at.x - hinge.point.x, at.y - hinge.point.y)) < 1e-6,
    'about the joint');
});
