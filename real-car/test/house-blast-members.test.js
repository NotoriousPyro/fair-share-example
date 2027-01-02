/* node --test real-car/test/house-blast-members.test.js — a blast or a blow
 * on a house breaks the studs and boards where it lands, at its own height,
 * and spares what is out of reach or behind an intact wall. A wide blast —
 * the warhead's wave — breaks the same members, but draws them grouped and
 * bounded instead of one object each. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function town(mode) {
  const context = { console, performance };
  context.window = context.self = context;
  vm.createContext(context);
  ['js/vendor/three.min.js', 'js/models/wall-courses.js', 'js/data/tuning.js', 'js/models/buildings.js',
    'js/models/structural-parts.js', 'js/models/rubble-support.js',
    'js/models/exposed-room.js', 'js/models/interior-damage.js', 'js/models/roof-debris.js',
    'js/rotor-strike.js', 'js/world/building-registry.js', 'js/models/support-motion.js',
    'js/models/residential-parts.js', 'js/models/residential-spans.js', 'js/models/residential-stairs.js',
    'js/models/residential-rafters.js', 'js/models/residential-roof.js',
    'js/models/house-structure.js', 'js/models/house-stairs.js', 'js/models/interiors.js', 'js/assets/glass-crack.js', 'js/models/broken-pane.js',
    'js/physics-detail.js', 'js/structural-debris.js',
    'js/models/blast-members.js', 'js/building-damage.js', 'js/building-restoration.js',
    'js/flame-texture.js'
  ].filter(file => fs.existsSync(path.join(__dirname, '..', file)))
    .forEach(file => loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context));
  const { RC, THREE } = context;
  const any = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 :
    k === 'data' ? new Uint8ClampedArray(1 << 20) : any(), apply: () => any(), set: () => true });
  context.document = { createElement: () => ({ getContext: any }) };
  const scene = new THREE.Scene();
  RC.core = { scene };
  RC.car = { groundHeight: () => 0, state: { pos: new THREE.Vector3(500, 0, 500) } };
  RC.app = { getState: () => 'play' };
  RC.rotorStrike = { update() {} };
  RC.models.fracturedWall = { pieces: () => null, strike: () => ({ hole: true }), strikeSoon() {}, update() {},
    changed: () => false, register() {}, clear() {}, punch() {}, restore() {},
    cut: () => () => 0, collapse() {} };
  RC.models.interiorDamage = { struck() {}, update() {}, clear() {}, gap() {} };
  RC.impactDebris = { emit() {} };
  if (mode) RC.save = { load: () => ({ physicsDetail: mode }), save() {} };
  /* a timber home, 8 by 6, two storeys, front on +z; opts.roof draws its
     gable, opts.walls makes it brick */
  function home(x, opts) {
    opts = opts || {};
    const g = new THREE.Group();
    g.name = 'home';
    g.position.set(x || 0, 0, opts.z || 0);
    g.userData.size = { x: 8, z: 6, height: 5.6 };
    g.userData.floorY = 0.3;
    g.userData.wallHeight = 5.3;
    g.userData.storeys = 2;
    g.userData.roofColour = '#4d4845';
    g.userData.construction = { walls: opts.walls || 'timber' };
    g.userData.plan = { outline: [[-4, 3], [4, 3], [4, -3], [-4, -3]],
      windows: [],
      front: { x: 1.5, z: 3 } };
    if (opts.roof) {
      /* the drawn gable: two tilted slabs meeting at the ridge */
      const slopeLen = Math.hypot(3.2, 1.5), angle = Math.atan2(1.5, 3.2);
      [1, -1].forEach(s => {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.1, slopeLen),
          new THREE.MeshBasicMaterial());
        panel.position.set(0, 6.35, s * 1.6);
        panel.rotation.x = s * angle;
        g.add(panel);
      });
    }
    const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 5.6, 0.2),
      new THREE.MeshBasicMaterial());
    wall.position.set(0, 2.8, 3);
    g.add(wall);
    scene.add(g);
    RC.buildingDamage.prepare(g);
    return g;
  }
  /* [... ] keeps these arrays of this realm, so deepStrictEqual can compare them */
  const members = () => [...scene.children].filter(o => o.name === 'member');
  const grouped = () => [...scene.children].filter(o => o.name === 'members');
  const groupedIds = () => grouped().reduce((all, o) => all.concat([...o.userData.members]), []);
  /* the ids of the frame's own members, not of roof sections (r0/...) */
  const frameIds = () => members().map(o => o.userData.id).concat(groupedIds())
    .filter(id => /^f\d\//.test(id)).sort();
  const roofIds = () => members().map(o => o.userData.id).concat(groupedIds()).filter(id => /^r\d\//.test(id)).sort();
  const settle = () => { for (let i = 0; i < 40; i++) RC.buildingDamage.update(0.05); };
  return { RC, THREE, scene, home, members, grouped, groupedIds, frameIds, roofIds, settle };
}

test('a shell at ground level breaks the studs and boards it hits', () => {
  const { RC, THREE, home, members, settle } = town();
  home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 4.2), 4, 400000);
  settle();
  const pieces = members();
  assert.ok(pieces.length > 0, 'members came loose');
  assert.ok(pieces.every(p => /^f0\//.test(p.userData.id)),
    'only the wall facing the blast: ' + pieces.map(p => p.userData.id).join(','));
  assert.ok(pieces.some(p => /\/s0\//.test(p.userData.id)), 'ground floor members');
});

test('a rocket into the upstairs wall breaks that floor, not the ground floor', () => {
  const { RC, THREE, home, members, settle } = town();
  home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 4.4, 4.2), 4, 400000);
  settle();
  const pieces = members();
  assert.ok(pieces.length > 0, 'members came loose');
  assert.ok(pieces.some(p => /\/s1\//.test(p.userData.id)),
    'upstairs members: ' + pieces.map(p => p.userData.id).join(','));
  assert.ok(pieces.every(p => /^f0\//.test(p.userData.id)), 'the wall facing the blast');
});

test('a blast indoors in a corner breaks both of its walls, and none behind it', () => {
  for (const [radius, joules] of [[4, 600000], [12, 600000]]) {
    const { RC, THREE, home, frameIds, settle } = town();
    home(0);
    RC.buildingDamage.blast(new THREE.Vector3(2.6, 1.0, 1.6), radius > 4 ? radius : 2.5, joules);
    settle();
    const sides = new Set(frameIds().map(id => id.split('/')[0]));
    assert.deepStrictEqual([...sides].sort(), ['f0', 'f1'], 'radius ' + radius);
  }
});

test('a distant miss breaks nothing', () => {
  const { RC, THREE, home, members, settle } = town();
  const house = home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 30), 4, 400000);
  settle();
  assert.strictEqual(members().length, 0, 'out of reach');
  assert.ok(!RC.buildingDamage.harmed(house));
  /* near enough to look at, too faded to break: the falloff spares it */
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 6.9), 4, 40000);
  settle();
  assert.strictEqual(members().length, 0, 'faded out before the wall');
});

test('a blow that opens the wall takes the members in the hole with it', () => {
  const { RC, THREE, home, members, settle } = town();
  const house = home(0);
  house.updateMatrixWorld(true);
  RC.buildingDamage.hit(house, { x: 0, z: 3, nx: 0, nz: 1 }, 25, () => null, () => null, 1400);
  settle();
  const pieces = members();
  assert.ok(pieces.length > 0, 'the members in the hole came loose');
  assert.ok(pieces.every(p => /^f0\//.test(p.userData.id)), 'the struck wall only');
});

test('repair puts the house back whole', () => {
  const { RC, THREE, home, members, settle } = town();
  const house = home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 4.2), 4, 400000);
  settle();
  assert.ok(members().length > 0);
  RC.buildingDamage.restore(house);
  settle();
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 4.2), 4, 400000);
  settle();
  assert.ok(members().length > 0, 'hit again after repair, members break again');
});

test('the warhead\'s wide blast sends no single members flying from each house', () => {
  const { RC, THREE, home, members, grouped, groupedIds, settle } = town();
  home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 8), 520, 120000);
  settle();
  assert.strictEqual(members().length, 0, 'no single member flies');
  assert.ok(grouped().length > 0 && groupedIds().length > 0,
    'the frame breaks all the same, drawn as grouped pieces');
});

/* the joules that put the same load on the front wall (1.2 m off) at another
   radius: the falloff is joules * (1 - d / radius) */
function equalLoad(joules, from, to) {
  const d = 1.2;
  return joules * (1 - d / from) / (1 - d / to);
}

test('a wide blast breaks the same members as a close one of equal force, drawn grouped', () => {
  const close = town(), wide = town();
  close.home(0);
  wide.home(0);
  close.RC.buildingDamage.blast(new close.THREE.Vector3(0, 1.0, 4.2), 24, 60000);
  wide.RC.buildingDamage.blast(new wide.THREE.Vector3(0, 1.0, 4.2), 26, equalLoad(60000, 24, 26));
  close.settle();
  wide.settle();
  const flown = close.members().map(p => p.userData.id).sort();
  assert.ok(flown.length > 0, 'the close blast sends members flying');
  const broken = wide.groupedIds().sort();
  assert.ok(broken.length > 0, 'the wide blast breaks members too');
  assert.deepStrictEqual(wide.frameIds().filter(id => /^f\d\//.test(id) &&
    !wide.groupedIds().includes(id)), [], 'no single member flies from the wide blast');
  /* every member the close blast drew, the wide blast broke as well */
  assert.deepStrictEqual(flown.filter(id => !broken.includes(id)), [],
    'the wide blast breaks every member the close one drew');
  /* and it draws them as fewer objects than the close blast's one each */
  assert.ok(wide.grouped().length < flown.length,
    'grouped: ' + wide.grouped().length + ' pieces against ' + flown.length + ' flown');
  assert.deepStrictEqual([...new Set(broken.map(id => id.split('/')[2].replace(/[0-9]+$/, '')))],
    [...new Set(flown.map(id => id.split('/')[2].replace(/[0-9]+$/, '')))],
    'the same kinds of member break');
});

test('a wide blast releases the same roof sections as a close one of equal force', () => {
  const close = town(), wide = town();
  close.home(0, { roof: true });
  wide.home(0, { roof: true });
  close.RC.buildingDamage.blast(new close.THREE.Vector3(0, 1.0, 4.2), 24, 400000);
  wide.RC.buildingDamage.blast(new wide.THREE.Vector3(0, 1.0, 4.2), 26, equalLoad(400000, 24, 26));
  close.settle();
  wide.settle();
  assert.ok(close.roofIds().length > 0, 'the close blast drops roof sections');
  assert.deepStrictEqual(wide.roofIds(), close.roofIds(),
    'the wide blast drops the same sections');
});

test('the warhead\'s wave breaks every house\'s frame but draws bounded debris', () => {
  const { RC, THREE, scene, home, members, grouped, groupedIds, frameIds, settle } = town();
  for (let i = 0; i < 16; i++) home((i % 4) * 14 - 21, { z: Math.floor(i / 4) * 14 - 14, roof: true });
  scene.updateMatrixWorld(true);
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 0), 520, 800000);
  settle();
  assert.ok(groupedIds().length > 0, 'the frames break under the wave');
  assert.strictEqual(frameIds().filter(id => !groupedIds().includes(id)).length, 0,
    'no single member flies from any house');
  assert.strictEqual(grouped().length, 24, 'live grouped debris is bounded across houses');
  assert.strictEqual(members().length, 0, 'no roof section or floor flies on its own either');
});

test('the same wave breaks the same members in Reduced and in Full', () => {
  const reduced = town('reduced'), full = town('full');
  reduced.home(0, { roof: true });
  full.home(0, { roof: true });
  reduced.RC.buildingDamage.blast(new reduced.THREE.Vector3(0, 1.0, 8), 520, 800000);
  full.RC.buildingDamage.blast(new full.THREE.Vector3(0, 1.0, 8), 520, 800000);
  reduced.settle();
  full.settle();
  assert.deepStrictEqual(reduced.groupedIds().sort(), full.groupedIds().sort(),
    'the same members break');
  assert.deepStrictEqual(reduced.roofIds(), full.roofIds(), 'the same roof sections give way');
});

test('repair after a wide blast puts the house back and it breaks again', () => {
  const { RC, THREE, home, members, grouped, settle } = town();
  const house = home(0, { roof: true });
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 8), 520, 800000);
  settle();
  assert.ok(members().length > 0 || grouped().length > 0, 'the wide blast breaks the frame');
  RC.buildingDamage.restore(house);
  settle();
  assert.strictEqual(members().length, 0, 'the debris is cleared');
  assert.strictEqual(grouped().length, 0, 'the grouped pieces are cleared');
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 8), 520, 800000);
  settle();
  assert.ok(grouped().length > 0, 'hit again after repair, the frame breaks again');
});

test('a wide blast breaks masonry courses as well as timber', () => {
  const { RC, THREE, home, groupedIds, frameIds, settle } = town();
  home(0, { walls: 'brick' });
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 8), 520, 800000);
  settle();
  assert.ok(groupedIds().some(id => /\/course[0-9]+$/.test(id)),
    'brick courses break: ' + groupedIds().slice(0, 3).join(','));
  assert.strictEqual(frameIds().filter(id => !groupedIds().includes(id)).length, 0,
    'no single course flies');
});

test('a wide blast too faded breaks nothing', () => {
  const { RC, THREE, home, members, grouped, settle } = town();
  home(0, { roof: true });
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 30), 520, 40000);
  settle();
  assert.strictEqual(members().length, 0, 'nothing flies');
  assert.strictEqual(grouped().length, 0, 'nothing breaks grouped either');
});

test('a wide blast from inside takes the nearest wall only', () => {
  const { RC, THREE, home, frameIds, settle } = town();
  home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 0), 30, 400000);
  settle();
  const ids = frameIds();
  assert.ok(ids.length > 0, 'the nearest wall loses members');
  assert.ok(ids.every(id => /^f0\//.test(id)),
    'only the nearest wall: ' + [...new Set(ids.map(id => id.split('/')[0]))].join(','));
});

test('a floor or roof may give way in a house nothing has cut yet', () => {
  const { RC } = town();
  const frame = {}, cut = [0, 1, 0, 1, 0, 1];
  RC.models.residentialParts = { strike: () => ({ broke: [], fell: [] }) };
  /* building-damage.js cuts the drawing where what it gives up was */
  RC.models.blastMembers.blast(frame, {}, { box: cut, load: 1 }, null,
    { floors: f => f.notches.push(cut), roofs: f => f.notches.push(cut) });
  assert.strictEqual(frame.notches.length, 2);
});

test('what falls is made ready over several frames before it is let go', () => {
  const { RC, THREE, home } = town();
  let frame = 0;
  const cutAt = [], releasedAt = [];
  RC.models.fracturedWall.cut = () => {
    cutAt.push(frame);
    return () => { releasedAt.push(frame); return 0; };
  };
  home(0, { roof: true });
  RC.buildingDamage.blast(new THREE.Vector3(0, 1.0, 3.6), 8, 4000000);
  for (; frame < 400; frame++) RC.buildingDamage.update(0.05);
  assert.ok(releasedAt.length > 0, 'the house came down');
  assert.ok(releasedAt[0] > cutAt[0], 'cut in frame ' + cutAt[0] + ', let go in ' + releasedAt[0]);
});

test('a rocket that drops an upper floor as its first blow goes through', () => {
  const { RC, THREE, scene, settle } = town();
  for (let variant = 0; variant < 4; variant++) {
    const house = RC.models.buildings.house(variant);
    house.position.set(100 * variant, 0, 0);
    scene.add(house);
    RC.buildingDamage.prepare(house);
    const { x: wide, z: deep } = house.userData.size;
    for (const [x, z] of [[-wide / 2, deep / 2 + 1], [wide / 2 + 1, 0], [0, -deep / 2 - 1], [-wide / 2 - 1, 0]]) {
      RC.buildingDamage.blast(new THREE.Vector3(100 * variant + x, 1.2, z), 9, 320000);
    }
  }
  settle();
});

test('loose timbers do not rest on the floor of a storey that has come down', () => {
  const { RC, THREE, home, members, settle } = town();
  const floors = [], made = RC.structuralDebris.body;
  RC.structuralDebris.body = (object, o) => { if (o.floor) floors.push(o.floor); return made(object, o); };
  home(0);
  RC.buildingDamage.blast(new THREE.Vector3(0, 4.4, 4.2), 4, 400000);
  settle();
  assert.ok(members().length && floors.length, 'members came loose');
  const upstairs = () => floors[0](0, 0, 3.6);
  assert.ok(upstairs() > 2, 'the upper floor carries while it stands: ' + upstairs());
  RC.buildingDamage.blast(new THREE.Vector3(0, 1, 0), 20, 40000000);
  for (let i = 0; i < 600; i++) RC.buildingDamage.update(0.05);
  assert.ok(upstairs() < 0.5, 'and not once its bay is down: only the ground floor is left: ' + upstairs());
});

test('a house by the eye is worked out before it is struck, and breaks the same', () => {
  const strike = ready => {
    const t = town(), { RC, THREE } = t;
    const house = t.home(0, { roof: true });
    let worked = 0;
    const register = RC.models.residentialParts.register;
    RC.models.residentialParts.register = plan => { worked++; return register(plan); };
    if (ready) {
      RC.camera = { camera: { position: new THREE.Vector3(0, 2, 12) } };
      RC.buildingRegistry.near = () => [{ body: house }];
      t.settle();
      assert.equal(worked, 1, 'once, however long the eye stays');
    }
    const before = worked;
    RC.buildingRegistry.near = () => [{ body: house, solids: [house] }];
    RC.buildingDamage.blast(new THREE.Vector3(0, 1.2, 3.5), 9, 320000);
    assert.equal(worked - before, ready ? 0 : 1);
    return [t.frameIds(), t.roofIds()];
  };
  assert.deepEqual(strike(true), strike(false));
});

test('on a slow machine a house falls in the time that passed, not in capped frames', () => {
  const updates = elapsed => {
    const { RC, THREE, home } = town();
    const house = home(0);
    RC.core.elapsed = elapsed;
    const wall = RC.models.fracturedWall, bricks = wall.update;
    wall.update = dt => { assert.strictEqual(dt, elapsed, 'loose bricks too'); bricks(dt); };
    RC.buildingDamage.blast(new THREE.Vector3(0, 1, 0), 20, 40000000);
    let count = 0;
    while (RC.buildingDamage.busy(house) && count < 2000) { RC.buildingDamage.update(0.05); count++; }
    assert.ok(!RC.buildingDamage.busy(house), 'it comes to rest');
    return count;
  };
  /* four frames a second against twenty */
  const quick = updates(0.05), slow = updates(0.25);
  assert.ok(slow < quick / 2, slow + ' frames against ' + quick);
});
