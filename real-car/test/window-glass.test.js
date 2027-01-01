/* node --test real-car/test/*.test.js — windows that are only painted on a
 * facade break too: every side and storey a blast reaches. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function town() {
  /* a canvas that takes any drawing, so that the facades get their pictures */
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  const context = { console, document: { createElement: () => ({ getContext: () => ink }) } };
  context.window = context.self = context;
  vm.createContext(context);
  const load = file => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  ['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/residential-detail.js',
    'js/building-damage.js'].forEach(load);
  const { RC, THREE } = context;
  const scene = new THREE.Scene();
  RC.core = { scene };
  RC.car = { groundHeight: () => 0 };
  RC.models.fracturedWall = { pieces: () => null, strike: () => null, collapse() {}, clear() {} };
  RC.models.brokenPane = { create(pane) {
    const mesh = new THREE.Group();
    mesh.userData = { pane, hit: () => 1, dispose() {} };
    return mesh;
  } };
  const broken = () => scene.children.filter(o => o.userData.pane).map(o => o.userData.pane);
  return { RC, THREE, scene, broken };
}

const sides = panes => [...new Set(panes.map(p => Math.round(p.normal.x) + ',' + Math.round(p.normal.z)))].sort();
const storeys = panes => new Set(panes.map(p => p.center.y.toFixed(1))).size;

for (const [name, side] of [['blueHouse', '1,0'], ['station', '-1,0'], ['clinic', '-1,0'], ['house', '1,0']]) {
  test('a blast beside the ' + name + ' breaks that side, up and down, once', () => {
    const { RC, scene, broken } = town();
    const body = name === 'house' ? RC.models.buildings.house(0, 6) : RC.models.buildings[name]();
    scene.add(body);
    const [x] = side.split(',').map(Number);
    const at = { x: x * (body.userData.size.x / 2 + 3), y: 1, z: 0 };
    RC.buildingDamage.blast(at, 10, 1000);
    const first = broken();
    assert.ok(sides(first).includes(side), 'sides ' + sides(first));
    assert.ok(!sides(first).includes(-x + ',0'), 'not the far side');
    assert.ok(storeys(first) > 1, 'storeys ' + storeys(first));
    RC.buildingDamage.blast(at, 10, 1000);
    assert.strictEqual(broken().length, first.length);
  });
}

test('the framed windows on the blue house front break under a bumper', () => {
  const { RC, scene, broken } = town();
  const body = RC.models.buildings.blueHouse();
  scene.add(body);
  RC.buildingDamage.hit(body, { x: 4, z: -6, nx: 0, nz: -1 }, 10, null, null, 1400);
  assert.strictEqual(broken().length, 1);
  assert.ok(broken()[0].center.z < -6.05, 'in the frame, clear of the wall');
});
