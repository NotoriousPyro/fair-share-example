/* node --test real-car/test/*.test.js — every standing building, the big ones
 * too, loses storeys and comes down under enough shelling. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function town() {
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, performance, document: { createElement: () => ({ getContext: () => ink }) } };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/residential-detail.js', 'js/models/airport.js',
    'js/models/nature.js',
    'js/models/landmark-damage.js', 'js/models/exposed-room.js', 'js/models/roof-debris.js',
    'js/building-damage.js'].forEach(load);
  const { RC, THREE } = context;
  const scene = new THREE.Scene();
  RC.core = { scene };
  RC.car = { groundHeight: () => 0 };
  RC.models.fracturedWall = { pieces: () => null, strike() {}, collapse() {}, shatter() {}, clear() {}, update() {},
    register() {} };
  RC.models.brokenPane = { create(pane) {
    const mesh = new THREE.Group();
    mesh.userData = { pane, hit: () => 1, dispose() {} };
    return mesh;
  } };
  return { RC, scene };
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
