/* node --test real-car/test/*.test.js — every standing building, the big ones
 * too, loses storeys and comes down under enough shelling. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town() {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance: { now: () => 0 }, document: { createElement: () => ({ getContext: () => ink }) } };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => loadScript(context, path.join(__dirname, '..', file));
  ['js/vendor/three.min.js', 'js/models/wall-courses.js', 'js/models/buildings.js', 'js/models/residential-detail.js', 'js/models/airport.js',
    'js/models/nature.js', 'js/models/civic-detail.js',
    'js/models/landmark-damage.js', 'js/models/exposed-room.js', 'js/models/roof-debris.js',
    'js/world/building-registry.js', 'js/models/support-motion.js', 'js/building-damage.js'].forEach(load);
  const { RC, THREE } = context;
  const scene = new THREE.Scene();
  RC.core = { scene };
  RC.car = { groundHeight: () => 0 };
  RC.models.fracturedWall = { pieces: () => null, strike() {}, collapse() {}, cut: () => () => 0, clear() {}, update() {},
    register() {} };
  RC.models.brokenPane = { create(pane) {
    const mesh = new THREE.Group();
    mesh.userData = { pane, hit: () => 1, dispose() {} };
    return mesh;
  } };
  return { RC, scene, THREE };
}

for (const [name, make] of [
  ['hospital', m => m.buildings.hospital()],
  ['airportHangar', m => m.buildings.airportHangar()],
  ['airport-terminal', m => m.airport.terminal()],
  ['control-tower', m => m.airport.controlTower()],
  ['barn', m => m.nature.barn()],
  ['silo', m => m.nature.silo()]]) {
  test('shelled on every side, the ' + name + ' gives way and is left open', () => {
    const t = town(), body = make(t.RC.models), D = t.RC.buildingDamage;
    t.scene.add(body);
    assert.ok(D.covers(body));
    const { x, z } = body.userData.size;
    for (let round = 0; round < 3; round++) {
      for (const [px, pz] of [[0, z / 2 + 2], [0, -z / 2 - 2], [x / 2 + 2, 0], [-x / 2 - 2, 0]]) {
        D.blast({ x: px, y: 1, z: pz }, Math.max(x, z), 900000);
      }
    }
    assert.ok(D.footprint(body), 'what is solid has changed');
    t.RC.rotorStrike = t.RC.structuralParts = t.RC.models.interiorDamage = { update() {} };
    for (let frame = 0; frame < 3000 && !D.fallen(body); frame++) D.update(0.05);
    assert.ok(D.fallen(body), 'storeys come down');
  });
}

test('no broken pane hangs in the hole rammed through the station', () => {
  const t = town(), body = t.RC.models.buildings.station(), D = t.RC.buildingDamage;
  t.scene.add(body);
  const x = body.userData.size.x / 2;
  for (let z = -10; z <= 10; z += 2) D.hit(body, { x, z, nx: 1, nz: 0 }, 30);   /* cracks the windows */
  D.blast({ x: x + 1, y: 1, z: 2 }, 6, 900000);                                  /* and the wall gives */
  const holes = D.openings(body).holes;
  const inHole = t.scene.children.filter(o => o.userData.pane).filter(o => {
    const at = o.userData.pane.center;
    return at.y < 3 && holes.some(h => at.x > h.x0 && at.x < h.x1 && at.z > h.z0 && at.z < h.z1);
  });
  assert.ok(inHole.length, 'a window stood where the wall gave');
  assert.strictEqual(inHole.filter(o => o.visible).length, 0);
});

test('nothing of a fallen hospital is left hanging over it', { timeout: 60000 }, () => {
  const t = town(), body = t.RC.models.buildings.hospital(), D = t.RC.buildingDamage;
  const { THREE } = t;
  t.scene.add(body);
  const { x, z } = body.userData.size;
  for (let round = 0; round < 3; round++) {
    for (const [px, pz] of [[0, z / 2 + 2], [0, -z / 2 - 2], [x / 2 + 2, 0], [-x / 2 - 2, 0]]) {
      D.blast({ x: px, y: 1, z: pz }, Math.max(x, z), 900000);
    }
  }
  t.RC.rotorStrike = t.RC.structuralParts = t.RC.models.interiorDamage = { update() {} };
  /* until the collapse is done and nothing is still falling: the frames
     after that change nothing, and the falling hospital makes each cost */
  for (let frame = 0; frame < 4000 && !(D.fallen(body) && !D.busy(body)); frame++) D.update(0.05);
  body.updateMatrixWorld(true);
  let high = 0;
  body.traverse(o => {
    if (!o.isMesh) return;
    const at = o.geometry.attributes.position, index = o.geometry.index, v = [0, 1, 2].map(() => new THREE.Vector3());
    for (let n = 0; n + 2 < (index ? index.count : at.count); n += 3) {
      v.forEach((p, k) => p.fromBufferAttribute(at, index ? index.getX(n + k) : n + k).applyMatrix4(o.matrixWorld));
      if (Math.min(v[0].y, v[1].y, v[2].y) > 12 && new THREE.Triangle(...v).getArea() > 0.01) high++;
    }
  });
  assert.strictEqual(high, 0);
});

test('a hospital reception that has come down is no longer indoors', () => {
  let down = false;
  const building = { name: 'hospital', position: { x: 0, z: 0 }, userData: { size: { x: 60, z: 50 } },
    traverse() {} };
  const world = { getObjectByName: () => building, parent: null };
  const scene = { getObjectByName: () => world };
  building.parent = world;
  const context = { RC: { buildingDamage: { fallenAt: () => down } } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'js/hospital.js'), 'utf8'), context);
  const lobby = { x: 0, z: 22 };
  context.RC.hospital.handover(scene);
  assert.ok(context.RC.hospital.inLobby(lobby));
  down = true;
  assert.ok(!context.RC.hospital.inLobby(lobby));
});
