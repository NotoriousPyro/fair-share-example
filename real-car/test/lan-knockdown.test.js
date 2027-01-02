/* node --test real-car/test/ — a friend knocked off his feet is seen lying. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const read = f => fs.readFileSync(__dirname + '/../js/' + f, 'utf8');

test('his own game says he is down, and on the ground he stood on', () => {
  let frame;
  const body = { figure: { position: { y: 3 } } };
  const ps = { mode: 'foot', pos: { x: 0, z: 0 }, heading: 0 };
  const RC = { lan: { id: 1, role: 'host', peers: [], generation: () => 0, motion: d => { frame = d; } },
    player: { state: ps, body, fallen: null } };
  vm.runInNewContext(read('lan/motion.js'), { window: { RC }, RC, performance });
  RC.lanMotion.update(1);
  assert.strictEqual(frame[0][6], 1);
  RC.player.fallen = { front: false };
  body.figure.position.y = 2.4;          /* lifted by the way he lies */
  RC.lanMotion.update(1);
  assert.deepStrictEqual([frame[0][3], frame[0][6]], [3000, 33]);
  RC.player.fallen = { front: true };
  RC.lanMotion.update(1);
  assert.strictEqual(frame[0][6], 97);
  assert.ok(RC.lanMotion.clean(frame, false), 'and it is taken on the other side');
});

test('the friend\'s figure falls and stands again with it', () => {
  let moved, pose = 1;
  const falls = [];
  const nil = () => {};
  const part = () => ({ init: nil, update: nil, restore: nil, rest: nil, step: nil, stop: nil, on: nil });
  const material = () => ({ clone: material, dispose: nil });
  const rig = { body: { material: material() }, armL: { rotation: {} },
    armR: { rotation: {}, parent: { rotation: {} } } };
  const RC = {
    lan: { id: 1, on: nil, define: nil },
    lanLobby: part(), lanNames: Object.assign(part(), { of: () => 'Ben' }),
    lanMotion: { init: m => { moved = m; }, update: nil, sample: () => ({ x: 0, y: 3, z: 0, h: 0, m: 1, pose }) },
    lanPopulation: part(), lanState: part(), lanVehicles: Object.assign(part(), { sitting: () => null, aboard: () => [] }), lanFoot: part(), lanCombat: part(),
    lanAircraft: part(), ammoCaches: part(), lanBikes: part(), lanStandby: part(), lanBunker: part(), lanFalls: part(), lanGlass: part(), lanArms: { restore: nil, show: nil }, lanArrest: { init: nil, update: nil, restore: nil },
    app: { getState: () => 'play' },
    models: { characters: { driver: () => ({ traverse: fn => fn({ isMesh: true }) }),
      skin: () => ({ skinned: {}, pivot: new THREE.Group(), minY: 0, size: { height: 1.68 }, rig }) },
      bedStep: { make: part }, playerCrouch: () => Object.assign(part(), { amount: 0 }) },
    fightPoses: { make: part }, gait: { make: part }, homes: { stairAt: () => null },
    core: { scene: { add: nil } },
    player: { makeContactShadow: () => new THREE.Object3D(), layFall: (f, root, r, x, y) => falls.push(y),
      fallOn: () => true, fallFrom: (dx, dz) => ({ dx, dz }) }
  };
  const g = { measureText: () => ({ width: 10 }), clearRect: nil, fillRect: nil, fillText: nil };
  const document = { createElement: () => ({ getContext: () => g }) };
  vm.runInNewContext(read('lan/world.js'), { window: { RC }, RC, THREE, document, performance });
  RC.lanWorld.init();
  moved({ m: 1 }, 2);
  RC.lanWorld.update(0.02);
  const a = RC.lanWorld.avatar(2);
  assert.strictEqual(a.fall, null);
  pose = 1 | 32;
  RC.lanWorld.update(0.02);
  assert.ok(a.fall.dz > 0, 'thrown on his back, away from where he faces');
  assert.deepStrictEqual(falls, [3], 'on the floor he stood on');
  pose = 1;
  RC.lanWorld.update(0.02);
  assert.strictEqual(a.fall, null);
  /* punched: foot-combat.js starts the fall before his game says he is down */
  const punched = a.fall = { dz: -1 };
  pose = 1 | 32;
  RC.lanWorld.update(0.02);
  assert.strictEqual(a.fall, punched, 'he falls once, not again from his feet');
  pose = 1;
  RC.lanWorld.update(0.02);
  assert.strictEqual(a.fall, null);
});
