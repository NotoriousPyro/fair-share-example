'use strict';
/* node --test real-car/test/*.test.js — the bunker's whole failure is dealt
 * in one blow, but the geometry of it is drawn over the frames that can
 * spare the time: the state (doors, rooms, collision) changes at once. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
  apply: () => ink, set: () => true });

/* the live bunker with the shared frame budget, and nobody about */
function rig() {
  const game = { console, performance, document: { createElement: () => ({ getContext: () => ink, style: {} }),
    body: { appendChild() {} } } };
  game.window = game.self = game;
  vm.createContext(game);
  ['vendor/three.min', 'models/army-bunker', 'models/bunker-structure', 'army-bunker', 'frame-budget']
    .forEach(n => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', n + '.js'), 'utf8'), game));
  const THREE = game.THREE, store = {};
  const figure = () => ({ root: new THREE.Group(), shadow: new THREE.Group(),
    rig: { spine: new THREE.Group() } });
  Object.assign(game.RC, {
    textures: { grass: () => null },
    save: { load: () => store, save() {} },
    player: { state: { pos: new THREE.Vector3(0, 0, 0), mode: 'foot' }, lightFigure() {}, down: false },
    gangs: { makeMember: figure, removeMember() {}, updateShadow() {} },
    hud: { flash() {} },
    crewThreats: { latest: 0, since: () => [] },
    arrest: { active: false },
    models: Object.assign(game.RC.models, { trees: { tree: () => new THREE.Object3D() } })
  });
  const scene = new THREE.Scene(), world = new THREE.Group();
  world.name = 'world';
  scene.add(world);
  game.RC.core = { scene };
  const army = game.RC.armyBunker;
  army.init(scene);
  const X = game.RC.models.armyBunker.SITE.x, Z = game.RC.models.armyBunker.SITE.z;
  return {
    game, army,
    /* the warhead's one blow of the whole charge, detonated in the hall */
    blow: () => army.blast({ x: X - 9, y: 1.4, z: Z + 4 }, 70, 2200000),
    frame() {
      game.RC.frameBudget.begin(performance.now(), true);
      army.update(1 / 60);
      game.RC.frameBudget.end();
    },
    settle() {
      let n = 0;
      while (army.settling && n < 600) { this.frame(); n++; }
      return n;
    },
    torn: () => army.site.children.some(o => !o.name),
    blocks: () => army.site.userData.blocks.length
  };
}

test('the state of a blow changes at once; its geometry follows over frames', () => {
  const g = rig(), stamp = g.army.site.userData.blockStamp, blocks = g.blocks();
  g.blow();
  assert.strictEqual(g.army.settling, true, 'geometry still to draw');
  assert.strictEqual(g.torn(), false, 'no rubble mesh in the blow\'s own frame');
  assert.ok(g.blocks() > blocks, 'the collision has the rubble at once');
  assert.strictEqual(g.army.site.userData.blockStamp, stamp + 1, 'one blow, one collision update');
  const n = g.settle();
  assert.ok(n > 1 && n < 600, 'settled over ' + n + ' frames, not in one');
  assert.ok(g.torn(), 'the rubble is drawn once settled');
  assert.strictEqual(g.army.settling, false);
});

test('one blow deals one strike: no state trickles in while the geometry settles', () => {
  const g = rig();
  g.blow();
  const blocks = g.blocks(), stamp = g.army.site.userData.blockStamp;
  g.settle();
  assert.strictEqual(g.blocks(), blocks, 'the collision does not change while drawing catches up');
  assert.strictEqual(g.army.site.userData.blockStamp, stamp, 'no second strike');
});

test('mending mid-collapse cancels the geometry that was waiting', () => {
  const g = rig(), blocks = g.blocks();
  g.blow();
  assert.strictEqual(g.army.settling, true);
  g.army.mend();
  assert.strictEqual(g.army.settling, false, 'the queued geometry is cancelled');
  for (let i = 0; i < 10; i++) g.frame();
  assert.strictEqual(g.torn(), false, 'nothing is drawn after the mend');
  assert.strictEqual(g.blocks(), blocks, 'the collision is whole again');
});
