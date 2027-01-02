/* node --test real-car/test/ — an opened timber house: broken boards only at
 * its outer walls, and rafters under the roof that still stands. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const read = file => fs.readFileSync(__dirname + '/../js/' + file, 'utf8');

test('no columns of siding stand inside an opened house', () => {
  const window = { RC: { models: {} } };
  vm.runInNewContext(read('models/exposed-room.js'), { window, RC: window.RC, THREE });
  /* two rooms side by side, both open to the fallen row in front */
  const bay = (i, j, fallen) => ({ i, j, fallen, x0: i * 3, x1: i * 3 + 3, z0: j * 3, z1: j * 3 + 3 });
  const bays = [bay(0, 0), bay(1, 0), bay(0, 1, true), bay(1, 1, true)];
  const next = (b, side) => bays.find(o => o.i === b.i + side[1] && o.j === b.j + side[2]);
  const paint = '#00ff00';
  const mesh = window.RC.models.exposedRoom.create({ bays, next, top: 3, base: 0.3,
    brick: '#aaaaaa', boards: paint, real: true });
  const pos = mesh.geometry.attributes.position, col = mesh.geometry.attributes.color;
  const painted = [];
  for (let i = 0; i < pos.count; i++) {
    if (col.getY(i) > 0.9 && col.getX(i) < 0.01) painted.push(pos.getX(i));
  }
  assert.ok(painted.some(x => x < 0.6) && painted.some(x => x > 5.4), 'torn at both outer walls');
  assert.ok(painted.every(x => x < 0.6 || x > 5.4), 'none between the two rooms');
});

test('rafters follow a standing slope and stop where the roof is gone', () => {
  const source = read('building-damage.js');
  const from = source.indexOf('function rafters(');
  const rafters = vm.runInNewContext('(' + source.slice(from, source.indexOf('/* (x, z) -> the lowest face', from)) + ')');
  const blocks = [];
  const roof = x => x > 0 ? null : 5 + x * 0.4;       /* only the west half stands */
  rafters({ x: 11, z: 9 }, 3, x => roof(x), (...b) => blocks.push(b));
  assert.ok(blocks.length > 20);
  for (const [x, y, , , , , , , lean] of blocks) {
    assert.ok(x < 0, 'under the standing half only');
    assert.ok(y < roof(x) && y > roof(x) - 0.4, 'just under it');
    assert.ok(Math.abs(Math.tan(lean) - 0.4) < 0.01, 'at its pitch');
  }
});

test('rafters stay under the roof when it sags', () => {
  const game = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
    'models/structural-parts', 'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage',
    'models/roof-debris', 'rotor-strike', 'world/building-registry', 'models/support-motion', 'building-damage']
    .forEach(name => loadScript(game, __dirname + '/../js/' + name + '.js'));
  const { THREE: T, RC } = game;
  RC.models.brokenPane = { create: () => { const g = new T.Group(); g.userData.hit = g.userData.dispose = () => {}; return g; } };
  const scene = new T.Scene(), house = RC.models.buildings.home('bungalow');
  scene.add(house);
  RC.core = { scene };
  RC.car = { groundHeight: () => 0, state: { pos: new T.Vector3(500, 0, 500) } };
  const size = house.userData.size;
  for (let hit = 0; hit < 6 && !RC.buildingDamage.footprint(house); hit++) {
    RC.buildingDamage.blast(new T.Vector3(size.x / 2, 1, size.z / 2), 6, 1500000, () => true);
    for (let frame = 0; frame < 240; frame++) RC.buildingDamage.update(1 / 60);
  }
  /* let the last of it finish bending: how many frames that takes depends on the machine */
  for (let frame = 0; frame < 240; frame++) RC.buildingDamage.update(1 / 60);
  const rafters = house.getObjectByName('rafters');
  assert.ok(rafters, 'rafters under what stands');
  const height = () => {
    const box = new T.Box3().setFromBufferAttribute(rafters.geometry.attributes.position);
    return box.min.y;
  };
  const bent = height();
  let straight;
  RC.buildingDamage.straight(house, () => { straight = height(); });
  assert.ok(bent < straight - 0.05, 'bent down with the house: ' + bent + ' of ' + straight);
});

test('a timber home struck open shows its framing until it is repaired', () => {
  const game = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
    'models/structural-parts', 'models/wall-courses', 'models/fractured-wall', 'models/residential-parts', 'models/house-structure', 'models/exposed-room',
    'models/house-stairs', 'models/interiors', 'models/interior-damage', 'models/roof-debris', 'rotor-strike', 'models/support-motion', 'building-damage']
    .forEach(name => loadScript(game, __dirname + '/../js/' + name + '.js'));
  const { THREE: T, RC } = game;
  RC.models.brokenPane = { create: () => { const g = new T.Group(); g.userData.hit = g.userData.dispose = () => {}; return g; } };
  RC.buildingRestoration = { touch() {}, update() {} };    /* what is hurt can be repaired */
  /* two storeys, and the first colours are boards */
  const scene = new T.Scene(), house = RC.models.buildings.house(0, 6);
  scene.add(house);
  RC.core = { scene };
  RC.car = { groundHeight: () => 0, state: { pos: new T.Vector3(500, 0, 500) } };
  assert.strictEqual(house.userData.wallFinish, 'lap', 'a boarded house');
  const front = house.userData.plan.outline[0][1];
  /* hard enough for the boards, not for the studs behind them */
  RC.buildingDamage.rotor(house, new T.Vector3(1, 4, front), new T.Vector3(0, 0, 1), 100000);
  for (let frame = 0; frame < 240; frame++) RC.buildingDamage.update(1 / 60);
  assert.ok(house.getObjectByName('framing'), 'studs in the hole');
  const loose = () => scene.children.filter(o => o.name === 'member').length;
  assert.ok(loose() > 0, 'what was struck out lies loose');
  RC.buildingDamage.restore(house);
  assert.ok(!house.getObjectByName('framing'), 'gone with the repair');
  assert.strictEqual(loose(), 0, 'and so is what broke off');
});

test('glass never stretches: a pane whose frame splits falls out as shards', () => {
  const game = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
    'models/structural-parts', 'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/structural-deformation',
    'models/house-structure', 'models/exposed-room', 'models/interior-damage', 'models/roof-debris',
    'rotor-strike', 'models/support-motion', 'building-damage']
    .forEach(name => loadScript(game, __dirname + '/../js/' + name + '.js'));
  const { THREE: T, RC } = game;
  const panes = [];
  RC.models.brokenPane = { create: pane => {
    const g = new T.Group();
    g.position.copy(pane.center);
    g.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), pane.normal);
    g.userData.hit = g.userData.dispose = () => {};
    panes.push(g);
    return g;
  } };
  let shards = 0;
  RC.impactDebris = { emit: kind => { if (kind === 'glass') shards++; } };
  const scene = new T.Scene(), house = RC.models.buildings.house(0, 6);
  scene.add(house);
  RC.core = { scene };
  RC.car = { groundHeight: () => 0, state: { pos: new T.Vector3(500, 0, 500) } };
  /* the wall under every pane gives by half: more than a frame takes up */
  const deformation = RC.models.structuralDeformation, attach = deformation.attachment;
  deformation.attachment = (...args) => {
    const delay = attach(...args);
    args[5].set(1, 1.5, 1);
    return delay;
  };
  const size = house.userData.size;
  /* two heavy strikes upstairs, side by side */
  for (const along of [0.2 * size.x, 0.2 * size.x + 1.2]) {
    RC.buildingDamage.rotor(house, new T.Vector3(along, 4.4, size.z / 2), new T.Vector3(0, 0, 1), 250000);
    for (let frame = 0; frame < 30; frame++) RC.buildingDamage.update(1 / 60);
  }
  for (const pane of panes) assert.strictEqual(pane.scale.toArray().join(), '1,1,1');
  assert.ok(panes.some(pane => !pane.visible), 'the glass of a split frame is gone');
  assert.ok(shards > 0, 'and falls as shards');
});

test('a floor falls with the wall under it, is not walked on, and comes back', () => {
  const game = { console: { log() {}, warn() {}, error() {} }, performance: { now: () => 0 } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
    'models/structural-parts', 'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/support-motion', 'models/residential-parts', 'models/residential-spans',
    'models/residential-stairs', 'models/house-structure', 'models/exposed-room', 'models/house-stairs',
    'models/interiors', 'models/interior-damage', 'models/roof-debris', 'rotor-strike', 'building-damage']
    .forEach(name => loadScript.run(read(name + '.js'), game));
  const { THREE: T, RC } = game;
  RC.models.brokenPane = { create: () => { const g = new T.Group(); g.userData.hit = g.userData.dispose = () => {}; return g; } };
  RC.buildingRestoration = { touch() {}, update() {} };
  const scene = new T.Scene(), house = RC.models.buildings.house(0, 6);
  scene.add(house);
  RC.core = { scene };
  RC.car = { groundHeight: () => 0, state: { pos: new T.Vector3(500, 0, 500) } };
  house.userData.plan = RC.models.interiors.streetPlan(0, house.userData.size.x, house.userData.size.z, 6);
  const stairs = house.userData.plan.stairs, side = -stairs.side;       /* away from the stairs */
  const x = side * house.userData.size.x / 2, z = house.userData.plan.front.z;
  for (let along = -z + 0.8; along < z; along += 1.6) {
    RC.buildingDamage.rotor(house, new T.Vector3(x, 1.2, along), new T.Vector3(side, 0, 0), 600000);
  }
  for (let frame = 0; frame < 240; frame++) RC.buildingDamage.update(1 / 60);
  assert.ok(RC.buildingDamage.floorGone(house, 1, x / 2, 0), 'nothing to stand on by the broken wall');
  assert.ok(!RC.buildingDamage.floorGone(house, 1, -x / 2, 0), 'the other side holds');
  assert.ok(!RC.buildingDamage.flightGone(house, 0), 'and the stairs on it');
  RC.buildingDamage.restore(house);
  assert.ok(!RC.buildingDamage.floorGone(house, 1, x / 2, 0), 'repaired');
});
