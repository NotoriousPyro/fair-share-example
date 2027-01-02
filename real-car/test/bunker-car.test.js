'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/* the real car and the real bunker in one scene: driven at its trench wall */
const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
  apply: () => ink, set: () => true });
function rig() {
  const game = { console: { log() {}, warn() {}, error() {} }, performance, addEventListener() {},
    document: { createElement: () => ({ getContext: () => ink }) } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'data/inputMap', 'vehicle-handling',
    'data/transmissions', 'transmission', 'tyre-forces', 'models/wheel-damage', 'body-attitude',
    'vehicle-impact', 'vehicle-roll', 'car', 'models/army-bunker', 'models/bunker-structure',
    'army-bunker'].forEach(name =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
  const THREE = game.THREE;
  const scene = new THREE.Scene(), world = new THREE.Group();
  world.name = 'world';
  scene.add(world);
  const figure = () => ({ root: new THREE.Group(), shadow: new THREE.Group(),
    rig: { spine: new THREE.Group() } });
  Object.assign(game.RC, {
    models: Object.assign(game.RC.models, { trees: { tree: () => new THREE.Object3D() } }),
    textures: { grass: () => null },
    gangs: { makeMember: figure, removeMember() {}, updateShadow() {} },
    player: { state: { pos: { x: 0, y: 0, z: 0 } }, lightFigure() {} },
    buildingRestoration: { touch() {} },
    wallImpact: { plaster: { texture: () => null } },
    lan: { id: 1, peers: [] }, lanMotion: { player: () => null }
  });
  game.RC.core = { scene, input: { keys: {} } };
  game.RC.armyBunker.init(scene);
  game.RC.car.init(scene);
  scene.updateMatrixWorld(true);
  const calls = [], hit = game.RC.armyBunker.carHit;
  game.RC.armyBunker.carHit = (at, normal, joules) => {
    calls.push(Math.round(joules));
    return hit(at, normal, joules);
  };
  return { game, car: game.RC.car, calls };
}

function drive(game, seconds, throttle, steer) {
  for (let t = 0; t < seconds * 60; t++) game.RC.car.update(1 / 60, { throttle, steer, brake: 0 });
}

const marks = game => game.RC.armyBunker.site.children.filter(o => o.name === 'bunker-mark').length;

test('a car driven hard at the trench wall wears it and leaves a mark', () => {
  const { game, car, calls } = rig();
  /* into the south trench, angled at its east wall */
  car.state.pos.set(-441.5, 0, 464);
  car.state.heading = -0.29;
  car.state.speed = 13;
  drive(game, 2.5, 0, 0);
  assert.ok(calls.length >= 1, 'the contact reached the bunker: ' + calls);
  assert.ok(calls.some(j => j >= 15000), 'a hard blow: ' + calls);
  assert.ok(marks(game) >= 1, 'a mark left: ' + marks(game));
  assert.strictEqual(game.RC.armyBunker.site.userData.mend(), true, 'something to mend');
});

test('a slow touch reaches the bunker and leaves nothing', () => {
  const { game, car, calls } = rig();
  /* a few metres off the same wall, barely moving */
  car.state.pos.set(-440, 0, 457);
  car.state.heading = -0.714;
  car.state.speed = 3;
  drive(game, 6, 0, 0);
  assert.ok(calls.length >= 1, 'the touch was felt: ' + calls);
  assert.ok(calls.every(j => j < 15000), 'all of them light: ' + calls);
  assert.strictEqual(marks(game), 0, 'no mark');
  assert.strictEqual(game.RC.armyBunker.site.userData.mend(), false, 'nothing worn');
});

test('a car resting against the wall strikes no further blows', () => {
  const { game, car, calls } = rig();
  /* nose into the east wall of the trench, pressing on the throttle */
  car.state.pos.set(-438.1, 0, 450);
  car.state.heading = -Math.PI / 2;
  car.state.speed = 0;
  drive(game, 3, 0.6, 0);
  assert.deepStrictEqual(calls, [], 'no blow from a resting car: ' + calls);
  assert.strictEqual(marks(game), 0);
  assert.strictEqual(game.RC.armyBunker.site.userData.mend(), false, 'nothing worn');
});
