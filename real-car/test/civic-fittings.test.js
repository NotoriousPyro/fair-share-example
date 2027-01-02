/* node --test real-car/test/*.test.js — the civic fittings: the hospital's,
 * clinic's and station's panes as parts at their actual levels and supports,
 * a struck pane cut out of the visible glass, the clinic's flights falling
 * through the shared stairs path when their wall gives way, and the
 * hospital's own flights and landings dropping and refusing the surface. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* the factories headless, with the rooms turns and the fittings wrap */
function town() {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance: { now: () => 0 } };
  context.document = { createElement: () => ({ getContext: () => ink }) };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/civic-detail.js',
    'js/models/civic-structure.js', 'js/models/house-stairs.js',
    'js/models/residential-spans.js', 'js/models/residential-stairs.js',
    'js/models/clinic-rooms.js', 'js/models/station-rooms.js',
    'js/models/pane-fittings.js', 'js/models/civic-fittings.js'].forEach(load);
  return context;
}

/* the damage stack, with frameOf exported for the tests */
function damage() {
  const game = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'models/wall-courses', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
    'models/civic-detail', 'models/civic-structure', 'models/pane-fittings', 'models/civic-fittings', 'models/structural-parts',
    'models/rubble-support', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage',
    'models/roof-debris', 'models/house-structure', 'models/residential-spans',
    'models/residential-stairs', 'rotor-strike', 'world/building-registry',
    'models/support-motion', 'building-damage'].forEach(name => {
    const source = fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8')
      .replace('return { carve: carve,', 'return { frameOf: frameOf, sectionCells: sectionCells, carve: carve,');
    vm.runInContext(source, game);
  });
  const { THREE, RC } = game;
  RC.models.brokenPane = { create: () => {
    const pane = new THREE.Group();
    pane.userData = { hit: () => 0, dispose() {} };
    return pane;
  } };
  RC.car = { state: { pos: new THREE.Vector3(999, 0, 999) }, groundHeight: () => 0 };
  return game;
}

function triangles(g) { return (g.index ? g.index.count : g.attributes.position.count) / 3; }

test('every civic building built carries its panes at their actual levels and supports', () => {
  const t = town(), RC = t.RC, fittings = RC.models.civicFittings;
  [['clinic', [0, 3.5, 7]], ['station', [0, 3, 6, 9]], ['hospital', [0, 4, 8, 12, 16, 20, 24]]]
    .forEach(([name, floors]) => {
      const shell = RC.models.buildings[name]();
      const panes = fittings.panes(shell);
      assert.ok(panes.length > 0, name + ' has panes: ' + panes.length);
      assert.strictEqual(shell.userData.civicPanes.length, panes.length, name + ': plain data');
      JSON.parse(JSON.stringify(shell.userData.civicPanes));   /* JSON-safe */
      panes.forEach(p => {
        assert.ok(p.id && p.supports.length > 0, name + ' ' + p.id + ' has supports');
        assert.strictEqual(p.shape.length, 6);
        assert.ok(floors.indexOf(p.floor) >= 0, name + ' ' + p.id + ' at a real floor: ' + p.floor);
      });
      /* the frame record agrees with the shell it was built for */
      const rec = shell.userData.structure, size = shell.userData.size;
      const xs = rec.outline.map(p => p[0]), zs = rec.outline.map(p => p[1]);
      assert.ok(Math.abs(Math.max(...xs) - Math.min(...xs) - size.x) < 0.01, name + ': outline x');
      assert.ok(Math.abs(Math.max(...zs) - Math.min(...zs) - size.z) < 0.01, name + ': outline z');
    });
});

test('a struck pane comes out of the visible glass, and clear puts it back', () => {
  const t = town(), RC = t.RC, fittings = RC.models.civicFittings;
  const clinic = RC.models.buildings.clinic();
  const panes = fittings.panes(clinic);
  const pane = panes[0];
  const mesh = pane.mesh, material = mesh.material;
  const before = triangles(mesh.geometry);
  const win = { x: pane.x, y: pane.y, z: pane.z, nx: pane.nx, nz: pane.nz, w: pane.w, h: pane.h };
  assert.strictEqual(fittings.struck(clinic, win, 0), false, 'a blow that only cracks leaves the pane');
  assert.strictEqual(triangles(mesh.geometry), before, 'cracked glass is not cut out');
  assert.strictEqual(fittings.struck(clinic, win, 1), true, 'the blow lands on the pane');
  RC.models.paneFittings.flush();   /* the cut is batched per glass mesh */
  assert.ok(triangles(mesh.geometry) < before, 'its triangles are cut out');
  /* the glass is drawn with vertexColors: the surviving panes keep their
     colour, or they would turn black */
  const color = mesh.geometry.attributes.color;
  assert.ok(color, 'the surviving glass keeps its colour attribute');
  assert.strictEqual(color.count, mesh.geometry.attributes.position.count,
    'a colour for every surviving vertex');
  let lit = 0;
  for (let i = 0; i < color.count * 3; i++) if (color.array[i] > 0) lit++;
  assert.ok(lit > 0, 'the colours carried over, not zeroed');
  assert.strictEqual(mesh.material, material, 'the material is untouched');
  assert.strictEqual(fittings.struck(clinic, win, 1), false, 'the same pane does not break twice');
  fittings.clear(clinic);
  assert.strictEqual(triangles(mesh.geometry), before, 'clear puts the glass back');
  assert.strictEqual(pane.gone, false);
});

test('a window left with too little wall comes away whole, its neighbour stays', () => {
  const g = damage(), RC = g.RC, THREE = g.THREE;
  const body = RC.models.buildings.station();
  const scene = new THREE.Scene();
  scene.add(body);
  scene.updateMatrixWorld(true);
  RC.core = { scene };
  RC.homes = { list: [] };
  const fittings = RC.models.civicFittings;
  const [window, next] = fittings.panes(body).filter(p => p.nx === 1 && p.y < 3)
    .sort((a, b) => a.z - b.z);
  const [glass, , bottom, top, z0, z1] = window.shape;
  const wall = glass - 0.05;
  /* the wall behind it up to just under the top of its frame, as a ram leaves it */
  const hole = (from, to) => [wall - 0.5, wall + 0.001, 0.3, top - 0.05, from, to];
  assert.deepStrictEqual(fittings.unseated(body, [hole(z0 - 0.5, z0)]).length, 0,
    'one side gone: it still hangs on the rest');
  /* corners of its glass, frame and lintel still standing proud of the wall */
  const standing = () => {
    let n = 0;
    body.levels[0].object.traverse(mesh => {
      if (!mesh.isMesh) return;
      const at = mesh.geometry.attributes.position, index = mesh.geometry.index;
      for (let i = 0; i < (index || at).count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(at, index ? index.getX(i) : i)
          .applyMatrix4(mesh.matrixWorld);
        if (v.x > wall + 0.01 && v.x < wall + 0.29 && v.y > bottom - 0.2 && v.y < top + 0.25 &&
            v.z > z0 - 0.15 && v.z < z1 + 0.15) n++;
      }
    });
    return n;
  };
  assert.ok(standing() > 0);
  const f = RC.buildingDamage.frameOf(body);
  f.notches = [hole(z0 - 0.5, z1 + 0.5)];
  for (let i = 0; i < 240; i++) RC.buildingDamage.update(1 / 30);
  assert.strictEqual(window.gone, true);
  assert.strictEqual(standing(), 0, 'nothing of it is left in the gap');
  const fell = f.pieces.filter(p => p.name === 'cladding');
  assert.ok(fell.length > 0, 'the frame comes down as debris');
  /* the wall itself falls by its own rules: no second copy of it */
  for (const piece of fell) {
    const size = new THREE.Box3().setFromObject(piece.children[0]).getSize(new THREE.Vector3());
    assert.ok(size.x < 0.4, 'only what stood proud of the wall: ' + size.x.toFixed(2));
    assert.ok(size.z < z1 - z0 + 0.5, 'only this window: ' + size.z.toFixed(2));
  }
  assert.strictEqual(next.gone, false, 'the next one stays');
  assert.strictEqual(fittings.unseated(body, f.cuts).length, 0, 'it falls once');
  fittings.clear(body);
  assert.strictEqual(window.gone, false, 'repaired');
  assert.strictEqual(fittings.unseated(body, f.cuts).length, 1, 'and can fall again');
});

test('the clinic flights fall through the shared path when their wall gives way', () => {
  const g = damage(), RC = g.RC, THREE = g.THREE;
  const body = new THREE.Group();
  body.name = 'clinic';
  body.userData.size = { x: 14, z: 18, height: 7 };
  body.userData.structure = JSON.parse(JSON.stringify(RC.models.civicStructure.frame('clinic')));
  body.userData.floorY = 0.08;
  /* the plan js/models/clinic-rooms.js lays out for the clinic */
  body.userData.plan = { commercial: true, floorY: 0.08, front: { x: 0, z: 9 },
    outline: [[-7, 9], [7, 9], [7, -9], [-7, -9]],
    stairs: { side: -1, levels: [0, 3.42], landings: [],
      flights: [{ x0: -6.75, x1: -5.65, zBottom: -2.925, zTop: -7.65, from: 0, to: 3.42, steps: 18 }],
      openings: [{ level: 1, x0: -6.75, z0: -7.65, x1: -5.65, z1: -2.925 }] } };
  body.add(new THREE.Mesh(new THREE.BoxGeometry(14, 7, 18).translate(0, 3.5, 0),
    new THREE.MeshBasicMaterial()));
  const scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  const f = RC.buildingDamage.frameOf(body);
  assert.strictEqual(RC.buildingDamage.flightGone(body, 0), false, 'nothing has fallen yet');
  /* a blast against the wall the flight hangs on */
  RC.buildingDamage.blast(new THREE.Vector3(-7, 2, -5), 4.5, 700000);
  for (let i = 0; i < 240; i++) RC.buildingDamage.update(1 / 30);
  assert.ok(f.walls.some(w => w.broken), 'the wall is holed');
  assert.strictEqual(RC.buildingDamage.flightGone(body, 0), true, 'the flight came down');
  assert.strictEqual(RC.buildingDamage.floorGone(body, 1, -6.2, -8), true, 'the landing went');
});

test('the hospital flights and landings fall and the surface refuses them', () => {
  const g = damage(), RC = g.RC, THREE = g.THREE;
  const fittings = RC.models.civicFittings;
  const body = new THREE.Group();
  body.name = 'hospital';
  body.userData.size = { x: 60, z: 50, height: 24 };
  body.userData.structure = JSON.parse(JSON.stringify(RC.models.civicStructure.frame('hospital')));
  body.add(new THREE.Mesh(new THREE.BoxGeometry(60, 24, 50).translate(0, 12, 0),
    new THREE.MeshBasicMaterial()));
  const scene = new THREE.Scene();
  scene.add(body);
  RC.core = { scene };
  const f = RC.buildingDamage.frameOf(body);
  fittings.giveWay(f);
  assert.strictEqual(f.flights.length, 10, 'two flights a storey, five storeys');
  assert.strictEqual(fittings.fallen(body).length, 0, 'nothing has come down yet');
  assert.strictEqual(RC.buildingDamage.flightGone(body, 0), false);
  assert.strictEqual(RC.buildingDamage.floorGone(body, 1, 0, 18), false);
  assert.strictEqual(fittings.surfaceGone(body, -1.5, 14, 1.37), false, 'the flight stands');
  /* take out the half landing the first flights count on */
  f.notches = f.notches || [];
  f.notches.push([-3, 3, 1.6, 2.4, 11, 12.9]);
  fittings.giveWay(f);
  assert.strictEqual(RC.buildingDamage.floorGone(body, 0, 0, 12), true, 'the half landing went');
  assert.strictEqual(RC.buildingDamage.flightGone(body, 0), true, 'the left flight stranded');
  assert.strictEqual(RC.buildingDamage.flightGone(body, 1), true, 'the right flight stranded');
  /* and the floors that draw them are told what came down, as boxes over
     what js/hospital-floors.js draws of each */
  const down = fittings.fallen(body).map(b => b.join(',')).sort().join(' ');
  assert.strictEqual(down, ['-3,-0.15,0.02,3.1,12.9,16.4', '-3,3,1.7,2.1,11,12.9',
    '0.15,3,1.5,5.1,12.9,16.4'].sort().join(' '),
    'the half landing and both flights, as drawn boxes');
  assert.strictEqual(fittings.surfaceGone(body, -1.5, 14, 1.37), true, 'the surface refuses');
  assert.strictEqual(fittings.surfaceGone(body, 0, 18, 4), false, 'the upper landing stands');
});

test('a fallen hospital flight is not drawn, and comes back with the restore', () => {
  const g = damage(), RC = g.RC, THREE = g.THREE;
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/hospital-floors.js'), 'utf8'), g);
  const fittings = RC.models.civicFittings, h = RC.hospitalFloors;
  /* the restoration desk, so a blast marks the body harmed and restore works */
  RC.buildingRestoration = { touch() {}, update() {}, clear() {} };
  const body = new THREE.Group();
  body.name = 'hospital';
  body.userData.size = { x: 60, z: 50, height: 24 };
  body.userData.structure = JSON.parse(JSON.stringify(RC.models.civicStructure.frame('hospital')));
  body.add(new THREE.Mesh(new THREE.BoxGeometry(60, 24, 50).translate(0, 12, 0),
    new THREE.MeshBasicMaterial()));
  const scene = new THREE.Scene(), world = new THREE.Group();
  world.name = 'world';
  world.add(body);
  scene.add(world);
  RC.core = { scene };
  const f = RC.buildingDamage.frameOf(body);
  const player = { pos: new THREE.Vector3(0, 0, 30), mode: 'foot' };
  const update = () => { for (let i = 0; i < 8; i++) h.update(scene, player, 0.05); };
  const drawn = () => {
    let n = 0;
    const floor = world.getObjectByName('hospital-floor-0');
    if (!floor) return 0;
    floor.traverse(o => {
      if (o.isMesh && o.geometry.attributes.position) n += o.geometry.attributes.position.count;
    });
    return n;
  };
  update();
  const whole = drawn();
  assert.ok(whole > 0, 'the ground floor is drawn: ' + whole);
  assert.strictEqual(fittings.fallen(body).length, 0, 'nothing has come down yet');
  /* the half landing the first flights count on comes down */
  f.notches = f.notches || [];
  f.notches.push([-3, 3, 1.6, 2.4, 11, 12.9]);
  fittings.giveWay(f);
  assert.strictEqual(fittings.fallen(body).length, 3, 'the landing and both its flights');
  /* a blow elsewhere bumps the version, and the floors rebuild without it */
  RC.buildingDamage.blast(new THREE.Vector3(0, 2, 25), 5, 800000);
  update();
  const gone = drawn();
  assert.ok(gone < whole, 'the fallen flight is not drawn: ' + gone + ' of ' + whole);
  /* restored, the stairs are drawn again */
  assert.strictEqual(RC.buildingDamage.restore(body), true, 'the hospital is restored');
  update();
  assert.strictEqual(drawn(), whole, 'back as built');
});

test('a falling wall is cut in rows of floors, not one sheet over several', () => {
  const g = damage(), RC = g.RC, THREE = g.THREE;
  const body = RC.models.buildings.hospital();
  const scene = new THREE.Scene();
  scene.add(body);
  scene.updateMatrixWorld(true);
  RC.core = { scene };
  const f = RC.buildingDamage.frameOf(body);
  assert.strictEqual(f.storey, 4, 'the hospital storeys are 4 m');
  const box = (x0, x1, y0, y1, z0, z1) =>
    new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
  /* a wall section five storeys tall along the west face */
  const cells = RC.buildingDamage.sectionCells(f, box(-30.2, -29.8, 4, 24, -25, 25), true);
  assert.ok(cells.length >= 5, 'at least one row a floor: ' + cells.length);
  cells.forEach(c => {
    assert.ok(c[3] - c[2] <= f.storey + 0.01, 'no row taller than a storey: ' + (c[3] - c[2]).toFixed(2));
  });
  /* the rows together cover the whole height, on the floor lines */
  assert.ok(Math.min(...cells.map(c => c[2])) <= 4, 'the rows start at the bottom');
  assert.ok(Math.max(...cells.map(c => c[3])) >= 24, 'the rows reach the top');
  cells.forEach(c => {
    const line = Math.round((c[2] + 0.003) / f.storey) * f.storey;
    assert.ok(Math.abs(c[2] + 0.003 - line) < 0.01, 'a row starts on a floor line: ' + c[2]);
  });
  /* across, the long wall still parts in two to a side: five rows, two columns */
  assert.strictEqual(cells.length, 10, 'five rows of two: ' + cells.length);
  const splits = new Set(cells.map(c => c[4] + ':' + c[5]));
  assert.strictEqual(splits.size, 2, 'two columns across the wall');
  /* a short wall keeps its width, but still comes in rows */
  const short = RC.buildingDamage.sectionCells(f, box(-30.2, -29.8, 0, 8, -3, 3), true);
  assert.strictEqual(short.length, 2, 'two storeys, two rows: ' + short.length);
  short.forEach(c => assert.ok(c[5] - c[4] >= 6, 'the short wall keeps its width'));
  /* what is not a wall is cut as roofDebris.cells cuts it */
  const slab = box(-30, 30, 23.6, 24, -25, 25);
  assert.deepStrictEqual(RC.buildingDamage.sectionCells(f, slab, false),
    RC.roofDebris.cells(slab, false), 'a floor slab is no wall');
});

test('a falling facade comes down in rows of floors, not one sheet', () => {
  const g = damage(), RC = g.RC, THREE = g.THREE;
  const body = RC.models.buildings.clinic();   /* two storeys of 3.5 m */
  const scene = new THREE.Scene();
  scene.add(body);
  scene.updateMatrixWorld(true);
  RC.core = { scene };
  RC.homes = { list: [] };
  /* every panel as it is cut and set falling, before the fall turns it and
     before settled piles are batched together: a child mesh keeps the matrix
     it was shown with, a batched pile's meshes have the identity */
  const heights = [];
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1].join();
  const add = scene.add.bind(scene);
  scene.add = (...objs) => {
    objs.forEach(o => {
      if (!o.isGroup) return;
      o.children.forEach(m => {
        if (!m.isMesh || !m.geometry || !m.geometry.attributes.position) return;
        if (m.matrix.elements.join() === identity) return;
        m.geometry.computeBoundingBox();
        const b = m.geometry.boundingBox.clone().applyMatrix4(m.matrix);
        heights.push(b.max.y - b.min.y);
      });
    });
    return add(...objs);
  };
  RC.buildingDamage.blast(new THREE.Vector3(9.5, 2, 0), 8, 1500000);
  for (let i = 0; i < 120; i++) RC.buildingDamage.update(1 / 30);
  const f = RC.buildingDamage.frameOf(body);
  assert.ok(heights.length > 0, 'the blast brings part of the clinic down');
  const tall = heights.filter(h => h > f.storey + 0.5);
  assert.deepStrictEqual(tall.map(h => +h.toFixed(2)), [],
    'no falling panel spans more than a storey');
});
