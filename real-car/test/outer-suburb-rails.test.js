/* node --test real-car/test/outer-suburb-rails.test.js — Mill Lane's many
 * independent railing runs share their standing draws without sharing their
 * collision indices or what a car and a friend lay over. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function load(extra) {
  const context = { THREE, console, RC: {} };
  context.window = context;
  vm.createContext(context);
  const run = name => loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context,
    { filename: name });
  ['data/map-graph', 'data/missions', 'data/parkedCars', 'data/placements', 'data/pois',
    'data/ambulance-calls', 'data/gang-territories', 'data/crew-encounters',
    'world/city-lots', 'world/outer-suburb', 'world/residential-infill'].forEach(run);
  context.RC.models = { outbuildings: { spec: () => ({}) } };
  run('models/outer-suburb');
  if (extra) extra(context);
  return context.RC;
}

function runs(root) {
  return root.children.filter(o => o.isGroup && o.rotation.order === 'YXZ');
}

function shared(root) {
  return root.getObjectByName('outer-suburb-railings');
}

function positions(root) {
  const group = shared(root), out = [];
  if (group) group.children.forEach(mesh => out.push(Array.from(mesh.geometry.attributes.position.array)));
  return out;
}

test('railing runs share area and material draws and keep every vertex', () => {
  const RC = load(), root = RC.models.outerSuburb.grounds(RC.outerSuburb), list = runs(root);
  assert.strictEqual(list.length, 102, 'two independently addressable runs per home');
  const group = shared(root);
  assert.ok(group, 'standing runs have a shared rendering group');
  const areas = new Set(), counts = {};
  list.forEach(run => {
    const mesh = run.children.find(o => o.isMesh);
    const material = mesh.name.slice('worn-'.length);
    const key = Math.floor(run.position.x / 100) + ':' + Math.floor(run.position.z / 100) + ':' + material;
    areas.add(key);
    counts[key] = (counts[key] || 0) + mesh.geometry.attributes.position.count;
    assert.strictEqual(mesh.visible, false, 'the old standing copy is not drawn twice');
  });
  assert.strictEqual(group.children.length, areas.size, 'one draw per area and original material');
  assert.ok(group.children.length <= 8, 'a hundred runs do not cost a hundred draws');
  group.children.forEach(mesh => {
    assert.strictEqual(mesh.geometry.attributes.position.count, counts[mesh.userData.area],
      'no railing geometry is lost or duplicated');
    assert.strictEqual(mesh.geometry.attributes.normal.count, mesh.geometry.attributes.position.count);
    assert.strictEqual(mesh.geometry.attributes.uv.count, mesh.geometry.attributes.position.count);
  });
});

test('laying one shared run leaves its neighbours standing and reset restores every vertex', () => {
  const RC = load(), root = RC.models.outerSuburb.grounds(RC.outerSuburb), list = runs(root);
  assert.ok(shared(root), 'the shared standing group exists');
  const before = positions(root), mesh = list[0].children.find(o => o.isMesh);
  const state = list[0].userData.shared;
  RC.models.outerSuburb.lay(0, -1);
  assert.ok(state, 'the run records its range in the shared mesh');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(RC.models.outerSuburb.fallen())), [[0, -1]]);
  assert.strictEqual(list[0].rotation.x, -1.45);
  assert.strictEqual(mesh.visible, true, 'only the fallen copy is drawn for that run');
  assert.strictEqual(list[1].rotation.x, 0, 'the neighbouring run stays upright');
  assert.strictEqual(list[1].children.find(o => o.isMesh).visible, false);
  const after = positions(root), group = shared(root), range = state.mesh.geometry.groups[state.part];
  after.forEach((array, i) => array.forEach((value, j) => {
    const mine = group.children[i] === state.mesh && j >= range.start * 3 &&
      j < (range.start + range.count) * 3;
    if (mine) assert.strictEqual(value, 0, 'the standing copy folds away instead of leaving a duplicate');
    else assert.strictEqual(value, before[i][j], 'every other vertex stays exactly as it was');
  }));
  RC.models.outerSuburb.reset();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(RC.models.outerSuburb.fallen())), []);
  assert.deepStrictEqual(positions(root), before, 'reset restores the shared geometry exactly');
  assert.strictEqual(mesh.visible, false);
  assert.strictEqual(list[0].rotation.x, 0);
});

test('flatten keeps the run collision index and tells friends the same gap', () => {
  const RC = load(), root = RC.models.outerSuburb.grounds(RC.outerSuburb), list = runs(root);
  const i = 4, run = list[i], calls = [];
  RC.gardenBoundaries = { railFell: (index, side) => calls.push([index, side]) };
  const heading = run.rotation.y, s = Math.sin(heading), c = Math.cos(heading);
  RC.models.outerSuburb.flatten({ speed: 2, heading: heading,
    pos: { x: run.position.x + 2.5 * s, z: run.position.z + 2.5 * c } });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(RC.models.outerSuburb.fallen())), [[i, -1]]);
  assert.deepStrictEqual(calls, [[i, -1]], 'the LAN parcel index is unchanged');
  assert.strictEqual(list[i + 1].rotation.x, 0, 'the next railing remains upright');
});

test('terrain draping leaves shared geometry whole and the fallen copy aligned', () => {
  const RC = load(context => {
    loadScript.run(fs.readFileSync(`${__dirname}/../js/world/road-mesh.js`, 'utf8'), context,
      { filename: 'world/road-mesh.js' });
  });
  RC.roadProfile = { ready: true, groundAt: () => 0.5,
    sloped: (x0, z0, x1, z1) => Math.max(x1 - x0, z1 - z0) > 3.5 };
  const root = RC.models.outerSuburb.grounds(RC.outerSuburb), list = runs(root);
  const run = list[0], state = run.userData.shared, mesh = run.children.find(o => o.isMesh);
  const before = state.mesh.geometry.attributes.position.count, unsettled = positions(root);
  RC.roadMesh.drape(root);
  root.updateMatrixWorld(true);
  const geometry = state.mesh.geometry, range = geometry.groups[state.part];
  assert.strictEqual(geometry.attributes.position.count, before, 'shared chunks are not subdivided');
  assert.deepStrictEqual(positions(root), unsettled, 'drape leaves the already shaped shared geometry alone');
  let total = 0;
  geometry.groups.forEach(group => {
    assert.strictEqual(group.start, total, 'groups stay contiguous');
    total += group.count;
  });
  assert.strictEqual(total, geometry.attributes.position.count);
  const attribute = geometry.attributes.position;
  const standing = new THREE.Vector3().fromBufferAttribute(attribute, range.start)
    .applyMatrix4(state.mesh.matrixWorld), frame = run.matrixWorld.clone(), draped = positions(root);
  RC.models.outerSuburb.lay(0, -1);
  const local = new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position, 0);
  assert.ok(local.applyMatrix4(frame).distanceTo(standing) < 1e-6,
    'the fallen copy starts on the same draped vertex');
  const values = attribute.array.slice(range.start * 3, (range.start + range.count) * 3);
  assert.ok(values.every(value => value === 0), 'only the draped standing range folds away');
  RC.models.outerSuburb.reset();
  assert.deepStrictEqual(positions(root), draped, 'reset restores the draped vertices');
  assert.strictEqual(mesh.geometry, state.own, 'reset gives back the run its own geometry');
});
