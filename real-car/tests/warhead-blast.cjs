/* The warhead goes off in rings, and the houses nearest to it must come
   down like the ones further out. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const loadScript = require('../test/helpers/load-script.js');

const game = { console: { log: console.log, warn() {}, error() {} }, performance: { now: () => 0 } };
game.window = game.self = game;
vm.createContext(game);
['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
  'models/structural-parts', 'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage',
  'models/roof-debris', 'rotor-strike', 'world/building-registry', 'models/support-motion',
  'models/residential-parts', 'models/residential-spans', 'models/residential-stairs', 'models/residential-rafters',
  'models/residential-roof', 'models/house-structure', 'physics-detail', 'models/structural-contact',
  'structural-debris', 'models/blast-members', 'building-damage', 'flame-texture', 'warhead-impact', 'warhead-effects', 'warhead-wave', 'blast-effects']
  .filter(name => fs.existsSync(path.join(__dirname, '../js', name + '.js')))
  .forEach(name => loadScript(game, path.join(__dirname, '../js', name + '.js')));
const { THREE, RC } = game;
/* the wave breaks the houses by the cloud's timing; the cloud itself is not seen here */
RC.warheadEffects.start = () => {};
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

/* what is seen is made ahead, so the menu can build its shaders */
RC.blast.prepare();
const ready = scene.children.filter(o => /^blast-/.test(o.name));
assert.equal(ready.map(o => o.name).sort().join(), 'blast-lumps,blast-puffs,blast-puffs,blast-puffs');
assert.ok(ready.find(o => o.name === 'blast-lumps').instanceColor, 'its colours are part of the shader');

/* cover comes from the buildings, wherever they hang in the scene */
const street = new THREE.Group();
street.position.set(0, 0, 100);
const cottage = RC.models.buildings.home('farmhouse');
street.add(cottage);
scene.add(street);
assert.ok(!RC.blast.clear({ x: -30, y: 1, z: 100 }, { x: 30, y: 1, z: 100 }), 'a house is in the way');
assert.ok(RC.blast.clear({ x: -30, y: 1, z: 130 }, { x: 30, y: 1, z: 130 }), 'nothing there');
scene.remove(street);
RC.blast.reset();
console.log('Blast cover: nested houses shield, and the pictures are made ahead.');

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

/* a LAN friend's own blast harms him and his car, and nothing else */
RC.blast.reset();
RC.car.groundHeight = () => 0;
const hurt = [], dented = [];
const mine = new THREE.Group();
mine.position.set(0, 0, -40);
RC.car.mesh = mine;
RC.car.health = { damage: (mesh, amount) => dented.push([mesh === mine, Math.round(amount)]) };
RC.car.blast = () => assert.fail('the other cars are the host\'s');
RC.buildingDamage.blast = () => assert.fail('so are the walls');
RC.camera = { shake() {} };
RC.satnavHealth = { hurt: amount => hurt.push(amount) };
RC.player = { state: { mode: 'foot', pos: new THREE.Vector3(30, 0, 0) }, props: [] };
const friend = age => {
  RC.blast.witness({ x: 0, y: 1, z: 0 }, age);
  for (let frame = 0; frame < 300; frame++) RC.blast.update(1 / 60);
};
friend(0);
assert.deepEqual(hurt, [Infinity], 'the flash kills him once, the rings add nothing');
assert.deepEqual(dented, [[true, 137]]);
friend(40);
assert.equal(hurt.length + dented.length, 2, 'one who comes late is not harmed');
console.log('Warhead for a LAN friend: harms him and his own car.');

/* a LAN host does not send or deal the warhead a second time: friends take
   it through witness() */
RC.blast.reset();
const told = [];
RC.lan = { id: 1 };
RC.lanCombat = { boom: kind => told.push('boom ' + kind), blasted: () => told.push('blasted') };
RC.car.blast = () => {};
RC.buildingDamage.blast = () => {};
const goOff = kind => {
  told.length = 0;
  RC.blast.detonate({ x: 0, y: 1, z: 0 }, { kind });
  for (let frame = 0; frame < 300; frame++) RC.blast.update(1 / 60);
  return told.slice();
};
assert.deepEqual(goOff('warhead'), []);
assert.deepEqual(goOff('rocket'), ['boom rocket', 'blasted']);
console.log('Warhead on a LAN host: friends get it once.');
