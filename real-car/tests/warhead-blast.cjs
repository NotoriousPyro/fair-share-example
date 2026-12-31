/* The warhead goes off in rings, and the houses nearest to it must come
   down like the ones further out. */
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');

const game = { console: { log: console.log, warn() {}, error() {} }, performance };
game.window = game.self = game;
vm.createContext(game);
['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
  'models/structural-parts', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage',
  'models/roof-debris', 'rotor-strike', 'building-damage', 'flame-texture', 'blast-effects']
  .filter(name => fs.existsSync(path.join(__dirname, '../js', name + '.js')))
  .forEach(name => vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
const { THREE, RC } = game;
/* panes need a canvas to draw their cracks on */
RC.models.brokenPane = { create: () => { const g = new THREE.Group(); g.userData.hit = g.userData.dispose = () => {}; return g; } };

const scene = new THREE.Scene();
const houses = [27, -55].map(x => {
  const h = RC.models.buildings.home('farmhouse');
  h.position.set(x, 0, 0);
  scene.add(h);
  return h;
});
RC.core = { scene };
RC.car = { groundHeight: () => 0, state: { pos: new THREE.Vector3(500, 0, 500) } };
RC.app = { getState: () => 'play' };
const furniture = [];
RC.furnitureImpact = { blast: (at, radius) => furniture.push(radius) };
/* what is seen needs a canvas: any call on it will do */
const any = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 :
  k === 'data' ? new Uint8ClampedArray(1 << 20) : any(), apply: () => any(), set: () => true });
game.document = { createElement: () => ({ getContext: any }) };

RC.blast.detonate({ x: 0, y: 1, z: 0 }, { kind: 'warhead' });
for (let frame = 0; frame < 900; frame++) {
  RC.blast.update(1 / 60);
  RC.buildingDamage.update(1 / 60);
}
houses.forEach(h => assert.ok(RC.buildingDamage.footprint(h),
  'the house ' + Math.abs(h.position.x) + ' m off comes down'));
assert.deepEqual(furniture, [70], 'the furniture is thrown once');
console.log('Warhead blast: near and far houses come down.');

/* what it throws is torn rubble, not toy blocks */
assert.notEqual(scene.getObjectByName('blast-lumps').geometry.type, 'BoxGeometry');
console.log('Blast rubble: jagged pieces.');

/* dust thins out at the ground it stands on, which is not always at zero */
RC.blast.reset();
RC.car.groundHeight = () => 5;
RC.blast.detonate({ x: 0, y: 6, z: 0 }, { kind: 'rocket' });
RC.blast.update(0.1);
const floors = scene.children.filter(o => o.name === 'blast-puffs' && o.geometry.instanceCount)
  .flatMap(o => Array.from({ length: o.geometry.instanceCount }, (_, i) => o.geometry.attributes.shape.getW(i)));
assert.ok(floors.length && floors.every(floor => floor === 5), 'the puffs know the ground: ' + floors.slice(0, 4));
console.log('Blast dust: thins out at the ground.');
