/* node --test real-car/test/residential-roof.test.js — a pitched roof is
 * bound to its rafter sections: read off the REAL models of
 * models/buildings.js (home kinds and street houses), only the sections that
 * lose their eaves wall or ridge end are released, with their drawn tilt,
 * and the far side stands. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const window = {};
const context = vm.createContext({ window, THREE, get RC() { return window.RC; }, console });
for (const file of ['buildings.js', 'residential-parts.js', 'residential-rafters.js',
  'residential-roof.js']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/models', file), 'utf8'), context);
}
const { buildings, residentialParts: parts, residentialRoof: roof,
  residentialRafters: rafters } = window.RC.models;

/* read a real model the way building-damage.js does */
function read(body, outline) {
  const data = body.userData;
  const eaves = data.size.height;           /* the wall top, as authored */
  const slope = roof.slope(body, roof.sampler(body, eaves), eaves);
  const sections = slope ? rafters.register({ outline: outline || data.plan.outline,
    eaves: slope.eaves, high: slope.high, ridge: slope.ridge,
    heightAt: slope.heightAt }) : [];
  return { data, eaves, slope, sections };
}

const KINDS = ['cottage', 'bungalow', 'farmhouse', 'ranch'];

test('real homes: the eaves are the authored wall top and the rise is the roofs own', () => {
  for (const kind of KINDS) {
    const body = buildings.home(kind);
    const r = read(body);
    assert.ok(r.slope, kind + ': a pitched roof is read');
    assert.ok(Math.abs(r.slope.eaves - r.data.size.height) < 0.01,
      kind + ': eaves from size.height');
    assert.ok(r.slope.rise > 0.5 && r.slope.rise < 4.5,
      kind + ': rise ' + r.slope.rise.toFixed(2) + ' is the roof, not the walls');
    assert.ok(r.sections.length >= 8, kind + ': sections ' + r.sections.length);
  }
});

test('real homes: a chimney is not read as the ridge', () => {
  const body = buildings.home('ranch');       /* its chimney stands inside the roof */
  const r = read(body);
  const stack = r.data.chimneys[0];
  const stackTop = r.eaves + 2.6 + 0.14;      /* as models/buildings.js builds it */
  assert.ok(r.slope.high < stackTop - 0.3,
    'high ' + r.slope.high.toFixed(2) + ' below the stack top ' + stackTop.toFixed(2));
  assert.ok(Math.abs(r.slope.high - (r.eaves + 2.27)) < 0.35,
    'high ' + r.slope.high.toFixed(2) + ' is the hip ridge');
});

test('real homes: the farmhouse L plan is covered, not four sections', () => {
  const r = read(buildings.home('farmhouse'));
  assert.ok(r.sections.length >= 15, 'sections ' + r.sections.length);
  /* most of the drawn roof lies inside some section's footprint */
  const at = r.slope.heightAt;
  const xs = r.data.plan.outline.map(p => p[0]), zs = r.data.plan.outline.map(p => p[1]);
  let roofed = 0, covered = 0;
  for (let x = Math.min(...xs) + 0.3; x <= Math.max(...xs) - 0.3; x += 0.5) {
    for (let z = Math.min(...zs) + 0.3; z <= Math.max(...zs) - 0.3; z += 0.5) {
      if (at(x, z) === null) continue;
      roofed++;
      if (r.sections.some(s => x >= s.box[0] && x <= s.box[1] && z >= s.box[2] && z <= s.box[3])) {
        covered++;
      }
    }
  }
  assert.ok(roofed > 50, 'sampled ' + roofed + ' roof points');
  assert.ok(covered / roofed > 0.7,
    'covered ' + covered + ' of ' + roofed + ' roof points');
});

test('real homes: debris keeps the drawn tilt, eaves end low, and the slope length', () => {
  for (const kind of ['cottage', 'bungalow']) {   /* ridge along x, and along z */
    const body = buildings.home(kind);
    const r = read(body);
    const s = r.sections.find(s => s.wall.out > 0 && s.high - s.eaves > 1);
    assert.ok(s, kind + ': a section on an outward wall');
    const geo = roof.debris(s, r.slope, '#884444');
    const pos = geo.attributes.position;
    const across = (x, z) => s.wall.axis === 'z' ? z : x;
    let loY = 1e9, hiY = -1e9, loC = 0, hiC = 0;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i), c = across(pos.getX(i), pos.getZ(i));
      if (y < loY) { loY = y; loC = c; }
      if (y > hiY) { hiY = y; hiC = c; }
    }
    assert.ok(Math.abs(loC - (s.wall.at + s.wall.out * 0.8)) <
      Math.abs(hiC - (s.wall.at + s.wall.out * 0.8)),
      kind + ': the eaves end is the low end (lo ' + loY.toFixed(2) + '@' + loC.toFixed(2) +
      ', hi ' + hiY.toFixed(2) + '@' + hiC.toFixed(2) + ')');
    /* the boarding reaches the ridge: its across span is the slope length */
    const board = s.parts.find(p => p.kind === 'board');
    const span = Math.abs(board.box[5] - board.box[4]) || Math.abs(board.box[1] - board.box[0]);
    const rise = board.box[3] - board.box[2];
    assert.ok(Math.hypot(span, rise) > span * 1.05,
      kind + ': slope length ' + Math.hypot(span, rise).toFixed(2) + ' over flat ' + span.toFixed(2));
  }
});

test('real street houses: eaves at the wall top, so the notch spares the upper floor', () => {
  for (const h of [5, 6]) {
    const body = buildings.house(1, h);
    const size = body.userData.size;
    /* the plan needs models/interiors.js; a street house is a plain rectangle */
    const outline = [[-size.x / 2, size.z / 2], [size.x / 2, size.z / 2],
      [size.x / 2, -size.z / 2], [-size.x / 2, -size.z / 2]];
    const r = read(body, outline);
    assert.ok(r.slope, 'house ' + h + ': a roof is read');
    assert.ok(Math.abs(r.slope.eaves - h) < 0.01, 'house ' + h + ': eaves at the wall top');
    assert.ok(r.slope.rise < h - 1,
      'house ' + h + ': rise ' + r.slope.rise.toFixed(2) + ' stays above the wall top');
    assert.ok(r.sections.length >= 6, 'house ' + h + ': sections ' + r.sections.length);
    for (const s of r.sections) {
      assert.ok(s.eaves > h - 0.6, 'house ' + h + ': section eaves ' + s.eaves.toFixed(2) +
        ' at the wall top, not down the upper floor');
    }
  }
});

/* ---- the bearing rules, on the members of models/residential-parts.js ---- */

const OUTLINE = [[-4, 3], [4, 3], [4, -3], [-4, -3]];
/* a gable along x: eaves 3.2 at |z| = 3, ridge 4.7 at z = 0 */
const gable = (x, z) => (Math.abs(z) <= 3 && Math.abs(x) <= 4 ? 3.2 + 1.5 * (1 - Math.abs(z) / 3) : null);

function fixture() {
  const structure = parts.register({ outline: OUTLINE, windows: [], floor: 0.3,
    storey: 2.9, top: 3.2, timber: true, door: { x: 1.5, z: 3, w: 0.96, h: 2.16 } });
  const slope = { ridge: 'x', eaves: 3.2, high: 4.7, heightAt: gable };
  const sections = rafters.register({ outline: OUTLINE, eaves: 3.2, high: 4.7,
    ridge: 'x', heightAt: gable });
  return { structure, sections, slope };
}

test('sections rise from their eaves wall and bear while it stands', () => {
  const { structure, sections } = fixture();
  assert.ok(sections.length >= 8, 'both eaves walls in strips: ' + sections.length);
  const front = sections.filter(s => s.wall.at === 3), back = sections.filter(s => s.wall.at === -3);
  assert.ok(front.length >= 3 && back.length >= 3, 'front and back walls carry sections');
  assert.ok(sections.every(s => s.wall.at === 3 || s.wall.at === -3),
    'gable ends carry none');
  assert.ok(sections.every(s => rafters.bears(structure, s)), 'all bear as built');
  for (const s of sections) {
    assert.ok(s.parts.some(p => p.kind === 'rafter'));
    assert.ok(s.parts.some(p => p.kind === 'ridge'));
    assert.ok(s.parts.some(p => p.kind === 'board'));
  }
  /* the front wall's right end takes a shell */
  parts.strike(structure, [2, 4.2, 0.3, 3.2, 2.6, 3.4], 999999);
  const lost = rafters.fallen(sections, structure);
  assert.ok(lost.length > 0, 'the struck stretch gives way');
  assert.ok(lost.every(s => s.wall.at === 3), 'only the slope over the struck wall');
  assert.ok(lost.every(s => s.wall.from < 4.2 && s.wall.to > 2), 'only the struck stretch');
  assert.ok(back.every(s => !s.gone), 'the far slope stands');
});

test('a section whose ridge ends lose their head plates falls too', () => {
  const { structure, sections } = fixture();
  /* every head and lintel on the gable end walls goes */
  structure.members.forEach(m => {
    if ((m.kind === 'head' || m.kind === 'lintel') &&
        Math.abs((m.box[0] + m.box[1]) / 2) > 3.5) m.gone = true;
  });
  const lost = rafters.fallen(sections, structure);
  assert.ok(lost.length > 0, 'the ridge loses its ends');
});

/* ---- the wiring through building-damage.js: blast, strike, repair ---- */

function town() {
  const ctx = { console, performance };
  ctx.window = ctx.self = ctx;
  vm.createContext(ctx);
  ['js/vendor/three.min.js', 'js/data/tuning.js', 'js/models/buildings.js',
    'js/models/structural-parts.js', 'js/models/rubble-support.js', 'js/models/wall-courses.js', 'js/models/fractured-wall.js',
    'js/models/exposed-room.js', 'js/models/interior-damage.js', 'js/models/roof-debris.js',
    'js/rotor-strike.js', 'js/world/building-registry.js', 'js/models/support-motion.js',
    'js/models/residential-parts.js', 'js/models/residential-spans.js', 'js/models/residential-stairs.js',
    'js/models/residential-rafters.js', 'js/models/residential-roof.js',
    'js/models/house-structure.js', 'js/building-damage.js', 'js/building-restoration.js',
    'js/flame-texture.js'
  ].filter(file => fs.existsSync(path.join(__dirname, '..', file)))
    .forEach(file => loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), ctx));
  const { RC } = ctx;
  const any = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 :
    k === 'data' ? new Uint8ClampedArray(1 << 20) : any(), apply: () => any(), set: () => true });
  ctx.document = { createElement: () => ({ getContext: any }) };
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
    g.userData.size = { x: 8, z: 6, height: 3.2 };   /* the wall top, as authored */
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
  return { RC, scene, home, pieces, settle };
}

test('a blast at the bearing corner releases that roof span, and the far side stands', () => {
  const { RC, home, pieces, settle } = town();
  home();
  RC.buildingDamage.blast(new THREE.Vector3(3.5, 1.0, 3.4), 3, 400000, () => true);
  settle();
  const ids = pieces().map(p => p.userData.id || '');
  const roofIds = ids.filter(id => /^r\d\//.test(id));
  assert.ok(roofIds.length > 0, 'roof sections came loose: ' + ids.join(','));
  assert.ok(roofIds.every(id => /^r0\//.test(id)),
    'only the slope over the struck wall: ' + roofIds.join(','));
  assert.ok(!ids.some(id => /^r2\//.test(id)), 'the far slope stands');
  const geo = pieces().find(p => /^r\d\//.test(p.userData.id || '')).children[0].geometry;
  assert.ok(geo.attributes.color, 'debris keeps the roof colour');
  assert.ok(RC.buildingDamage.version() > 0);
});

test('a strike through the eaves wall brings its members and the span above down together', () => {
  const { RC, home, pieces } = town();
  const house = home();
  RC.buildingDamage.rotor(house, new THREE.Vector3(3.5, 1.5, 3), new THREE.Vector3(0, 0, 1), 400000);
  for (let frame = 0; frame < 240; frame++) RC.buildingDamage.update(1 / 60);
  const ids = pieces().map(p => p.userData.id || '');
  assert.ok(ids.some(id => /^f/.test(id)), 'the struck wall members lie loose: ' + ids.join(','));
  assert.ok(ids.some(id => /^r0\//.test(id)), 'and the span above them: ' + ids.join(','));
  assert.ok(!ids.some(id => /^r2\//.test(id)), 'the far slope stands');
});

test('repair puts the roof back and it can give way again', () => {
  const { RC, home, pieces, settle } = town();
  const house = home();
  RC.buildingDamage.blast(new THREE.Vector3(3.5, 1.0, 3.4), 3, 400000, () => true);
  settle();
  assert.ok(pieces().some(p => /^r\d\//.test(p.userData.id || '')));
  RC.buildingDamage.restore(house);
  settle();
  assert.ok(!pieces().some(p => /^r\d\//.test(p.userData.id || '')), 'the roof is whole again');
  RC.buildingDamage.blast(new THREE.Vector3(3.5, 1.0, 3.4), 3, 400000, () => true);
  settle();
  assert.ok(pieces().some(p => /^r0\//.test(p.userData.id || '')), 'the span gives way again');
});

test('a wide blast, as the warhead\'s wave, throws no roof in pieces', () => {
  const { RC, home, pieces, settle } = town();
  home();
  RC.buildingDamage.blast(new THREE.Vector3(3.5, 1.0, 20), 90, 4e7, () => true);
  settle();
  assert.deepStrictEqual(pieces().map(p => p.userData.id).filter(id => /^r\d\//.test(id)), []);
});
