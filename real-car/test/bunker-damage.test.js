/* node --test real-car/test/*.test.js — the army bunker breaks: its steel
 * door and its concrete, each by itself, a roof once its walls are gone,
 * nothing through the earth, and a car's blow wears only what it strikes. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
  apply: () => ink, set: () => true });
const game = { console, performance, document: { createElement: () => ({ getContext: () => ink }) } };
game.window = game.self = game;
vm.createContext(game);
['vendor/three.min', 'models/army-bunker', 'models/bunker-structure'].forEach(n =>
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js', n + '.js'), 'utf8'), game));
game.RC.textures = { grass: () => null };
const model = game.RC.models.armyBunker;
const site = model.build().userData;

const structure = () => game.RC.models.bunkerStructure.create(site.structure, (x, z, x2, z2) =>
  !site.walls.some(w => model.crosses(x, z, x2, z2, w)));
const GRENADE = [7, 140000], TNT = [13, 650000];
const FRONT = { x: 0, y: 1.2, z: 15 };          /* in the porch, before the steel door */
const HALL = { x: -9, y: 1.4, z: 4 };
const kinds = list => [...new Set(list.map(p => p.kind))];

test('one grenade only wears the concrete, more of them break it', () => {
  const s = structure(), at = { x: -9, y: 1.4, z: 3 };
  assert.strictEqual(s.strike(at, ...GRENADE).length, 0);
  let broke = [], n = 1;
  while (!broke.length && n < 12) { broke = s.strike(at, ...GRENADE); n++; }
  assert.ok(broke.length && n >= 3, 'broke after ' + n);
  assert.ok(broke.every(p => p.kind === 'wall'));
});

test('the entrance and a wall far inside break each by itself', () => {
  const s = structure();
  const front = s.strike(FRONT, ...TNT);
  assert.ok(front.some(p => p.name === 'front'), 'the front door');
  const inner = part => part.kind !== 'door' && (part.z || part.z0 || part.a[1]) < 6;
  assert.ok(!front.some(inner), 'nothing in the hall');
  const hall = s.strike(HALL, ...TNT);
  assert.ok(hall.some(inner) && !hall.some(p => p.name === 'front'));
});

test('a roof comes down when most of what bears it is gone, the next bay stays', () => {
  const roofs = site.structure.filter(p => p.kind === 'roof');
  const s = structure();
  const broke = s.strike(HALL, ...TNT);
  assert.ok(kinds(broke).includes('roof'), 'fell: ' + kinds(broke));
  assert.ok(roofs.filter(r => !s.broken(r)).length > roofs.length * 0.6, 'the rest stands');
  s.reset();
  assert.ok(site.structure.every(p => !s.broken(p)));
});

test('nothing reaches down through the earth', () => {
  assert.strictEqual(structure().strike({ x: -9, y: 7, z: 4 }, ...TNT).length, 0);
});

test('the broken edge is drawn only beside lining that stands, as one mesh', () => {
  const s = structure(), THREE = game.THREE;
  const inner = site.structure.filter(p => p.kind === 'wall' && !p.out);
  const wall = inner.find(p => String(s.beside(p)) === 'true,true');
  const drawn = beside => game.RC.models.bunkerStructure.draw(wall, new THREE.MeshBasicMaterial(), beside);
  const size = mesh => mesh.geometry.attributes.position.count;
  assert.strictEqual(drawn([true, true]).children.length, 0);
  assert.ok(size(drawn([true, true])) > size(drawn([false, true])));
  assert.ok(size(drawn([false, true])) > size(drawn([false, false])));
  s.strike({ x: (wall.a[0] + wall.b[0]) / 2 + wall.n[0], y: 1.4, z: (wall.a[1] + wall.b[1]) / 2 + wall.n[1] }, 7, 900000);
  assert.ok(s.broken(wall));
});

test('the game loads it', () => {
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  assert.match(read('index.html'), /js\/models\/bunker-structure\.js/);
});

/* the bunker as the game has it, with nobody about but the player and a friend */
function bunker() {
  const touched = [], doors = [], friends = [];
  const figure = () => ({ root: new game.THREE.Group(), shadow: new game.THREE.Group(),
    rig: { spine: new game.THREE.Group() } });
  const scene = new game.THREE.Group(), world = new game.THREE.Group();
  world.name = 'world';
  scene.add(world);
  Object.assign(game.RC, {
    models: Object.assign(game.RC.models, { trees: { tree: () => new game.THREE.Object3D() } }),
    gangs: { makeMember: figure, removeMember() {} },
    player: { state: { pos: { x: 0, y: 0, z: 0 } }, lightFigure() {} },
    buildingRestoration: { touch: body => touched.push(body) },
    wallImpact: { plaster: { texture: () => null } },
    lan: { id: 1, peers: [2] }, lanMotion: { player: () => friends[0] }
  });
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/army-bunker.js'), 'utf8'), game);
  const army = game.RC.armyBunker;
  army.init(scene);
  army.onDoor = (name, open) => doors.push(name + ' ' + open);
  /* a blow from in the hall, which drops roof slabs */
  const hall = open => army.blast({ x: army.vault.x + HALL.x, y: HALL.y, z: army.vault.z + 8.9 + HALL.z }, ...TNT, open);
  return { army, hall, touched, doors, friends, RC: game.RC };
}
const rubble = army => army.site.userData.blocks.length;

test('a fallen roof leaves no rubble where a friend stands, and the same on his screen', () => {
  const g = bunker();
  assert.deepStrictEqual([...g.hall()], [], 'nobody under it');
  const heaped = rubble(g.army);
  g.army.mend();
  const slab = g.army.site.userData.structure.find(p => p.kind === 'roof' &&
    HALL.x > p.x0 && HALL.x < p.x1 && HALL.z > p.z0 && HALL.z < p.z1);
  g.friends.push({ x: g.army.vault.x + (slab.x0 + slab.x1) / 2, y: 0,
    z: g.army.vault.z + 8.9 + (slab.z0 + slab.z1) / 2 });
  const open = g.hall();
  assert.ok(open.length, 'left open over him');
  assert.strictEqual(rubble(g.army), heaped - open.length);
  g.army.mend();
  g.friends.length = 0;
  g.hall([...open]);                          /* told of it later */
  assert.strictEqual(rubble(g.army), heaped - open.length);
});

test('a bunker left alone is whole again with its doors shut', () => {
  const g = bunker();
  assert.strictEqual(g.army.site.userData.mend(), false, 'nothing to mend');
  g.army.setDoor('vault', true);
  g.hall();
  assert.strictEqual(g.touched[0], g.army.site);
  assert.strictEqual(g.army.site.userData.mend(), true);
  assert.ok(g.doors.includes('vault false'), 'the friends are told');
  assert.deepStrictEqual([...g.army.openDoors()], []);
  assert.strictEqual(g.army.site.userData.mend(), false);
});

/* a car's blow: the contact in the site's frame, the way it pushed (towards
   the car), the joules the crash absorbed */
function hit(g, at, normal, joules) {
  g.army.site.updateMatrixWorld(true);
  return g.army.carHit({ x: g.army.vault.x + at.x, y: at.y || 0.6, z: g.army.vault.z + 8.9 + at.z },
    normal, joules);
}
const marks = g => g.army.site.getObjectsByProperty('name', 'bunker-mark').length;
const torn = g => g.army.site.children.some(o => !o.name);
const TRENCH_WALL = { x: 2.3, z: 20 };      /* in the south trench, at its east wall */

test('a car touching the bunker slowly leaves nothing', () => {
  const g = bunker();
  assert.strictEqual(hit(g, TRENCH_WALL, { x: -1, z: 0 }, 5000), false);
  assert.strictEqual(marks(g), 0);
  assert.strictEqual(g.touched.length, 0, 'restoration is not told');
  assert.strictEqual(g.army.site.userData.mend(), false, 'nothing worn');
});

test('a hard hit wears what it struck and leaves its mark on the face', () => {
  const g = bunker();
  assert.strictEqual(hit(g, TRENCH_WALL, { x: -1, z: 0 }, 50000), true);
  assert.strictEqual(marks(g), 1, 'the mark of it');
  const m = g.army.site.children.find(o => o.name === 'bunker-mark');
  assert.ok(Math.abs(m.position.x - 2.58) < 0.3 && Math.abs(m.position.z - 20) < 0.6 &&
    Math.abs(m.position.y - 0.6) < 0.3, 'on the wall at the contact: ' + m.position.toArray());
  assert.strictEqual(g.touched[0], g.army.site, 'restoration is told');
  assert.strictEqual(g.army.site.userData.mend(), true, 'something to mend');
});

test('one blow, however hard, breaks nothing: the wear is bounded', () => {
  const g = bunker();
  const blocks = g.army.site.userData.blocks.length;
  hit(g, TRENCH_WALL, { x: -1, z: 0 }, 1e9);
  assert.strictEqual(torn(g), false, 'nothing tore open');
  assert.strictEqual(g.army.site.userData.blocks.length, blocks, 'nothing came down');
  let n = 1;
  while (!torn(g) && n < 40) { hit(g, TRENCH_WALL, { x: -1, z: 0 }, 1e9); n++; }
  assert.ok(n > 1 && torn(g), 'worn away by degrees, after ' + n + ' blows');
});

test('a hard hit on the steel door marks it, and the gate keeps working', () => {
  const g = bunker();
  const offer = () => g.army.action({ x: g.army.vault.x, y: 0, z: g.army.vault.z + 8.9 + 13.5 });
  assert.ok(/Open/.test(offer().text), 'the gate works before');
  for (let i = 0; i < 20; i++) hit(g, { x: 0, z: 14.1 }, { x: 0, z: 1 }, 1e9);
  assert.ok(marks(g) > 0, 'the steel is marked');
  assert.ok(/Open/.test(offer().text), 'the gate still works after twenty hard hits');
});

test('the marks are bounded, and mending clears them and the wear', () => {
  const g = bunker();
  for (let i = 0; i < 14; i++) hit(g, { x: 2.3, z: 18 + i * 0.5 }, { x: -1, z: 0 }, 20000);
  assert.strictEqual(marks(g), 10, 'the oldest goes');
  assert.strictEqual(g.army.site.userData.mend(), true, 'the marks are harm to mend');
  assert.strictEqual(marks(g), 0, 'mended clean');
  assert.strictEqual(g.army.site.userData.mend(), false, 'nothing left to mend');
});

test('the mark on a sliding door goes with the door, and no stone falls off steel', () => {
  const g = bunker(), site = g.army.site, door = site.userData.doors.front, thrown = [];
  g.RC.impactDebris = { emit: kind => thrown.push(kind) };
  site.updateMatrixWorld(true);
  assert.strictEqual(g.army.carHit({ x: site.position.x + door.box.x, y: 0.6,
    z: site.position.z + door.box.z + door.box.hz + 0.06 }, { x: 0, z: 1 }, 50000), true);
  const mark = door.leaf.getObjectByName('bunker-mark');
  assert.ok(mark, 'the mark is on the door');
  assert.deepStrictEqual(thrown, ['metal']);
  g.army.mend();
  assert.strictEqual(mark.parent, null, 'mended');
});
