/* node --test real-car/test/residential-roof.test.js — a pitched roof is
 * bound to its rafter sections: only the sections that lose their eaves wall
 * or ridge end are released, with their drawn tilt, and the far side stands. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const OUTLINE = [[-4, 3], [4, 3], [4, -3], [-4, -3]];
/* a gable along x: eaves 3.2 at |z| = 3, ridge 4.7 at z = 0 */
const gable = (x, z) => (Math.abs(z) <= 3 && Math.abs(x) <= 4 ? 3.2 + 1.5 * (1 - Math.abs(z) / 3) : null);

function town() {
  const context = { console, performance };
  context.window = context.self = context;
  vm.createContext(context);
  ['js/vendor/three.min.js', 'js/data/tuning.js', 'js/models/buildings.js',
    'js/models/structural-parts.js', 'js/models/rubble-support.js', 'js/models/fractured-wall.js',
    'js/models/exposed-room.js', 'js/models/interior-damage.js', 'js/models/roof-debris.js',
    'js/rotor-strike.js', 'js/world/building-registry.js', 'js/models/support-motion.js',
    'js/models/residential-parts.js', 'js/models/residential-spans.js', 'js/models/residential-stairs.js',
    'js/models/residential-rafters.js', 'js/models/residential-roof.js',
    'js/models/house-structure.js', 'js/building-damage.js', 'js/flame-texture.js'
  ].filter(file => fs.existsSync(path.join(__dirname, '..', file)))
    .forEach(file =>
      vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context));
  const { RC, THREE } = context;
  /* what is seen needs a canvas: any call on it will do */
  const any = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 :
    k === 'data' ? new Uint8ClampedArray(1 << 20) : any(), apply: () => any(), set: () => true });
  context.document = { createElement: () => ({ getContext: any }) };
  const scene = new THREE.Scene();
  RC.core = { scene };
  RC.car = { groundHeight: () => 0, state: { pos: new THREE.Vector3(500, 0, 500) } };
  RC.app = { getState: () => 'play' };
  RC.rotorStrike = { update() {} };
  RC.models.interiorDamage = { struck() {}, update() {}, clear() {}, gap() {} };
  RC.impactDebris = { emit() {} };
  function home() {
    const g = new THREE.Group();
    g.name = 'home';
    g.userData.size = { x: 8, z: 6, height: 4.7 };
    g.userData.floorY = 0.3;
    g.userData.wallHeight = 2.9;
    g.userData.storeys = 1;
    g.userData.roofColour = '#4d4845';
    g.userData.construction = { walls: 'timber' };
    g.userData.plan = { outline: OUTLINE, windows: [], front: { x: 1.5, z: 3 } };
    /* the drawn gable: two tilted slabs meeting at the ridge */
    const slopeLen = Math.hypot(3.2, 1.5), angle = Math.atan2(1.5, 3.2);
    [1, -1].forEach(s => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.1, slopeLen),
        new THREE.MeshBasicMaterial());
      panel.position.set(0, 3.95, s * 1.6);
      panel.rotation.x = s * angle;
      g.add(panel);
    });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(8, 2.9, 0.2), new THREE.MeshBasicMaterial());
    wall.position.set(0, 1.75, 3);
    g.add(wall);
    scene.add(g);
    RC.buildingDamage.prepare(g);
    return g;
  }
  const pieces = () => scene.children.filter(o => o.name === 'member');
  const settle = () => { for (let i = 0; i < 40; i++) RC.buildingDamage.update(0.05); };
  return { RC, THREE, scene, home, pieces, settle };
}

test('the drawn gable reads as a ridge along x, eaves 3.2, rise 1.5', () => {
  const { RC } = town();
  const slope = RC.models.residentialRoof.slope({ userData: { size: { x: 8, z: 6 } } }, gable, 3.2);
  assert.ok(slope);
  assert.equal(slope.ridge, 'x');
  assert.ok(Math.abs(slope.eaves - 3.2) < 0.01);
  assert.ok(Math.abs(slope.rise - 1.5) < 0.15);
  assert.strictEqual(RC.models.residentialRoof.slope({ userData: { size: { x: 8, z: 6 } } },
    () => 3.2, 3.2), null, 'a flat roof has no sections');
});

test('sections divide both slopes into strips with rafter, ridge and board parts', () => {
  const { RC } = town();
  const sections = RC.models.residentialRafters.register({
    outline: OUTLINE, eaves: 3.2, rise: 1.5, ridge: 'x', heightAt: gable });
  assert.ok(sections.length >= 10, 'both slopes in strips: ' + sections.length);
  const ids = new Set(sections.map(s => s.id));
  assert.equal(ids.size, sections.length, 'ids are unique');
  for (const s of sections) {
    assert.ok(s.parts.some(p => p.kind === 'rafter'));
    assert.ok(s.parts.some(p => p.kind === 'ridge'));
    assert.ok(s.parts.some(p => p.kind === 'board'));
    assert.ok(s.parts.every(p => p.id.startsWith(s.id + '/')), 'shared part ids');
    assert.ok(s.parts.filter(p => p.kind !== 'ridge').every(p => Math.abs(p.tilt) > 0.1),
      'the authored tilt is kept');
  }
  /* no roof over a strip means no section there */
  const hip = RC.models.residentialRafters.register({
    outline: OUTLINE, eaves: 3.2, rise: 1.5, ridge: 'x',
    heightAt: (x, z) => (Math.abs(x) < 2 && Math.abs(z) <= 3 ? gable(x, z) : null) });
  assert.ok(hip.length < sections.length, 'strips past the ridge ends have no roof');
});

test('a section bears while its eaves wall stands, and falls when it is struck', () => {
  const { RC } = town();
  const parts = RC.models.residentialParts;
  const structure = parts.register({ outline: OUTLINE, windows: [], floor: 0.3,
    storey: 2.9, top: 3.2, timber: true, door: { x: 1.5, z: 3, w: 0.96, h: 2.16 } });
  const sections = RC.models.residentialRafters.register({
    outline: OUTLINE, eaves: 3.2, rise: 1.5, ridge: 'x', heightAt: gable });
  const rafters = RC.models.residentialRafters;
  assert.ok(sections.every(s => rafters.bears(structure, s)), 'all bear as built');
  /* the front wall's right end takes a shell */
  parts.strike(structure, [2, 4.2, 0.3, 3.2, 2.6, 3.4], 999999);
  const lost = rafters.fallen(sections, structure);
  assert.ok(lost.length > 0, 'the struck stretch gives way');
  assert.ok(lost.every(s => s.side === 1), 'only the slope over the struck wall');
  assert.ok(lost.every(s => s.wall.from < 4.2 && s.wall.to > 2), 'only the struck stretch');
  assert.ok(sections.filter(s => s.side === 0).every(s => !s.gone), 'the far slope stands');
});

test('a blast at the bearing corner releases that roof span, and the far side stands', () => {
  const { RC, THREE, home, pieces, settle } = town();
  const house = home();
  RC.buildingDamage.blast(new THREE.Vector3(3.5, 1.0, 3.4), 3, 400000, () => true);
  settle();
  const roof = pieces().filter(p => /^r\d\//.test(p.userData.id || ''));
  assert.ok(roof.length > 0, 'roof sections came loose: ' + pieces().map(p => p.userData.id).join(','));
  assert.ok(roof.every(p => /^r1\//.test(p.userData.id)),
    'only the slope over the struck wall: ' + roof.map(p => p.userData.id).join(','));
  assert.ok(!pieces().some(p => /^r0\//.test(p.userData.id || '')), 'the far slope stands');
  const geo = roof[0].children[0].geometry;
  assert.ok(geo.attributes.color, 'debris keeps the roof colour');
  assert.ok(RC.buildingDamage.version() > 0);
});

test('a strike through the eaves wall brings its members and the span above down together', () => {
  const { RC, THREE, home, pieces } = town();
  const house = home();
  RC.buildingDamage.rotor(house, new THREE.Vector3(3.5, 1.5, 3), new THREE.Vector3(0, 0, 1), 400000);
  for (let frame = 0; frame < 240; frame++) RC.buildingDamage.update(1 / 60);
  const ids = pieces().map(p => p.userData.id || '');
  assert.ok(ids.some(id => /^f/.test(id)), 'the struck wall members lie loose: ' + ids.join(','));
  assert.ok(ids.some(id => /^r1\//.test(id)), 'and the span above them: ' + ids.join(','));
  assert.ok(!ids.some(id => /^r0\//.test(id)), 'the far slope stands');
});

test('repair puts the roof back and it can give way again', () => {
  const { RC, THREE, home, pieces, settle } = town();
  const house = home();
  RC.buildingDamage.blast(new THREE.Vector3(3.5, 1.0, 3.4), 3, 400000, () => true);
  settle();
  assert.ok(pieces().some(p => /^r\d\//.test(p.userData.id || '')));
  RC.buildingDamage.restore(house);
  settle();
  RC.buildingDamage.blast(new THREE.Vector3(3.5, 1.0, 3.4), 3, 400000, () => true);
  settle();
  assert.ok(pieces().some(p => /^r\d\//.test(p.userData.id || '')), 'the span gives way again');
});
