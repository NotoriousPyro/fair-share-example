/* A real house loses a corner: the roof comes down as many pieces, one after
   another, onto the ground, and what lies is batched again. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const loadScript = require('../test/helpers/load-script.js');

/* collapse work is spread over frames by the clock: here it stands still, so a
   frame does all of it however slow the machine is */
const game = { console: { log: console.log, warn() {}, error() {} }, performance: { now: () => 0 } };
game.window = game.self = game;
vm.createContext(game);
['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
  'models/structural-parts', 'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage', 'models/roof-debris',
  'rotor-strike', 'world/building-registry', 'models/support-motion', 'building-damage']
  .forEach(name => loadScript(game, path.join(__dirname, '../js', name + '.js')));
const { THREE, RC } = game;
/* panes need a canvas to draw their cracks on */
RC.models.brokenPane = { create: () => { const g = new THREE.Group(); g.userData.hit = () => {}; g.userData.dispose = () => {}; return g; } };

/* a sheet of 8 x 6 m is cut into panels that together cover it */
const sheet = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(8, 1, 6));
assert.equal(RC.roofDebris.cells(sheet).length, 20);
assert.equal(RC.roofDebris.cells(new THREE.Box3(sheet.min, new THREE.Vector3(1.5, 1, 1.5))).length, 0);

const scene = new THREE.Scene(), house = RC.models.buildings.home('farmhouse');
scene.add(house);
RC.core = { scene };
RC.car = { groundHeight: () => 0, state: { pos: new THREE.Vector3(500, 0, 500) } };

const falling = () => scene.children.filter(o => o !== house && o.type === 'Group' && o.children.length);
let most = 0;
const size = house.userData.size;
for (let hit = 0; hit < 6 && !RC.buildingDamage.footprint(house); hit++) {
  RC.buildingDamage.blast(new THREE.Vector3(size.x / 2, 1, size.z / 2), 6, 1500000, () => true);
  for (let frame = 0; frame < 120; frame++) {
    RC.buildingDamage.update(1 / 60);
    if (falling().length > most) most = falling().length;
  }
}
assert.ok(RC.buildingDamage.footprint(house), 'a bay came down');
assert.ok(most > 30, 'it came apart into many pieces: ' + most);
for (let frame = 0; frame < 1200; frame++) RC.buildingDamage.update(1 / 60);
const left = falling();
console.log('bays', RC.buildingDamage.footprint(house).length, 'most', most, 'left', left.length, 'meshes', left.reduce((n, g) => n + g.children.length, 0));
assert.ok(left.length < most / 3, 'and they are batched once they lie: ' + left.length);
const box = new THREE.Box3();
let highest = 0;
left.filter(g => !g.userData.high).forEach(g => { box.setFromObject(g); highest = Math.max(highest, box.min.y); });
assert.ok(highest < 1, 'nothing is left hanging: ' + highest.toFixed(1));

/* a sheet is drawn from below too, facing down and darker */
const flake = new THREE.PlaneGeometry(1, 1).toNonIndexed();
flake.setAttribute('color', new THREE.BufferAttribute(new Float32Array(18).fill(1), 3));
const both = RC.roofDebris.backed(flake);
assert.equal(both.attributes.position.count, 12);
assert.equal(both.attributes.normal.getZ(6), -1);
assert.ok(both.attributes.color.getX(6) < 0.5);

/* one piece: waits its turn, falls, lies flat */
const g = new THREE.Group();
const geo = new THREE.PlaneGeometry(2, 2).toNonIndexed();
geo.rotateX(-0.9);                             /* a pitched panel */
g.add(new THREE.Mesh(geo));
g.children[0].updateMatrix();
g.position.y = 5;
const s = RC.roofDebris.piece(g, 0, 0.5);
RC.roofDebris.step(s, 0.4);
assert.equal(g.position.y, 5, 'not yet');
RC.roofDebris.step(s, 1.0);
assert.ok(g.position.y < 5 && g.position.y > 0.3, 'on its way');
assert.equal(RC.roofDebris.step(s, 3), true);
assert.ok(g.position.y < 0.5);
const flat = new THREE.Box3().setFromObject(g, true);
assert.ok(flat.max.y - flat.min.y < 0.8, 'lies nearly flat, not squashed: ' + (flat.max.y - flat.min.y));
/* a face lying in a joint is cut off with a panel, not left behind */
const joint = RC.roofDebris.cells(sheet)[0];
assert.ok(joint[1] > 8 / 5 && joint[5] > 6 / 4, 'panels reach a hair past their joints');
/* a high gable breaks across too */
assert.ok(RC.roofDebris.cells(new THREE.Box3(sheet.min, new THREE.Vector3(8, 4, 1))).some(c => c[2] > 0));

/* a gable and a slope in one panel part, and the upright one lies down */
const gable = new THREE.PlaneGeometry(2, 3).toNonIndexed(), slope = new THREE.PlaneGeometry(2, 2).toNonIndexed();
slope.rotateX(-0.9);
const joined = new THREE.BufferGeometry();
['position', 'normal', 'uv'].forEach(n => joined.setAttribute(n, new THREE.BufferAttribute(
  Float32Array.from([...gable.attributes[n].array, ...slope.attributes[n].array]), gable.attributes[n].itemSize)));
const apart = RC.roofDebris.sheets(joined, new THREE.Matrix4());
assert.equal(apart.length, 2);
apart.forEach(geo => {
  const one = new THREE.Group();
  one.add(new THREE.Mesh(RC.roofDebris.backed(geo)));
  one.position.y = 5;
  const fall = RC.roofDebris.piece(one, 0, 0);
  RC.roofDebris.step(fall, 4);
  const lies = new THREE.Box3().setFromObject(one, true);
  assert.ok(lies.max.y - lies.min.y < 1, 'lies flat: ' + (lies.max.y - lies.min.y));
});

/* what lies is not left in the pink that evens out the grass light on eaves */
let pink = 0;
left.forEach(g => g.traverse(o => {
  const c = o.isMesh && o.geometry.attributes.color;
  for (let i = 0; c && i < c.count; i++) if (c.getX(i) > 1.02 && c.getZ(i) > 1.02 && c.getY(i) < 0.6) pink++;
}));
assert.equal(pink, 0, 'fallen pieces keep their painted colour: ' + pink);

console.log('Roofs: many pieces in turn, flat on the ground, batched.');
