/* Valuables upstairs: on every floor, clear of one another, the same each
   time, and one thing for one thief in a LAN game. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');
const THREE = require('../js/vendor/three.min.js');

const root = path.join(__dirname, '..');

function load(files, ctx) {
  ctx.RC = ctx.window.RC;
  vm.createContext(ctx);
  for (const f of files) loadScript(ctx, path.join(root, f));
  return ctx.window.RC;
}

test('things are set down on clear tables only, the same ones every time', () => {
  const RC = load(['js/models/loot.js', 'js/upper-loot.js'], { window: { RC: {} }, THREE });
  function floor() {
    const g = new THREE.Group();
    const table = x => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.7, 0.8), new THREE.MeshBasicMaterial());
      m.position.set(x, 0.35, 0);
      g.add(m);
      return { x0: x - 0.5, x1: x + 0.5, z0: -0.4, z1: 0.4, top: 0.7, room: 'room' + x };
    };
    g.position.set(5, 3, 2);
    g.userData = { kind: 'street', floorY: 3, valuables: [], supports: [table(0), table(3)] };
    /* the second one is piled high */
    const pile = new THREE.Mesh(new THREE.BoxGeometry(1, 0.2, 0.8), new THREE.MeshBasicMaterial());
    pile.position.set(3, 0.8, 0);
    pile.rotation.z = 0.3;
    g.add(pile);
    return g;
  }
  const a = floor(), b = floor();
  RC.upperLoot.place(a);
  RC.upperLoot.place(b);
  const list = g => g.userData.valuables.map(v => [v.name, v.object.position.x, v.object.position.y]);
  assert.strictEqual(a.userData.valuables.length, 1);
  assert(Math.abs(a.userData.valuables[0].object.position.y - 0.7) < 0.01);
  assert.deepStrictEqual(Array.from(list(a)), Array.from(list(b)));
  assert(RC.upperLoot.supported(a, a.userData.valuables[0]));
  a.children[0].geometry = new THREE.BufferGeometry();
  assert(!RC.upperLoot.supported(a, a.userData.valuables[0]));
});

function game(role) {
  const save = { robbed: {}, loot: [] }, sent = [], on = {};
  const RC = load(['js/loot.js', 'js/lan/loot.js'], { window: { RC: {} }, console });
  RC.save = { load: () => save, save() {}, addWallet() {} };
  RC.models = { loot: { laptop() {} } };
  RC.lan = { id: role === 'host' ? 1 : 2, role, peers: [2, 3], define() {},
    on: (type, fn) => { on[type] = fn; }, send: (type, d, to) => sent.push([type, to]) };
  RC.lanLoot.init();
  return { RC, save, sent, on };
}

test('the host gives a thing to the first who asks, and saves it as gone', () => {
  const g = game('host');
  g.on.claim(['10,20/1', 0], 2);
  assert.deepStrictEqual(g.sent, [['claim', 2], ['looted', 3]]);
  assert.strictEqual(g.save.robbed['10,20/1'].length, 1);
  assert.strictEqual(g.save.loot.length, 0);
  g.on.claim(['10,20/1', 0], 3);
  assert.deepStrictEqual(g.sent[2], ['looted', 3]);
  assert(!g.RC.loot.add('laptop', { house: '10,20/1', index: 0 }));
});

test('a guest takes only what the host grants, and keeps no record of the others', () => {
  const g = game('guest');
  let got = 0;
  g.RC.lanLoot.claim('a/1', 0, () => got++);
  assert.strictEqual(got, 0);
  g.on.claim(['a/1', 0]);
  assert.strictEqual(got, 1);
  g.on.looted(['a/1', 1]);
  assert(!g.RC.loot.add('laptop', { house: 'a/1', index: 1 }));
  assert.deepStrictEqual(Object.keys(g.save.robbed), []);
});

/* the survey of the blue house runs the town in real time, and this test is
   the first in the file to ask for it, so it pays that wait itself */
test('a city gives a thing to the first who asks and tells who comes later', { timeout: 60000 }, async () => {
  const root = require('node:path').join(__dirname, '..');
  const world = require('../lan-host/dedicated/world.js').create(
    require('../lan-host/dedicated/rules.js').load(require('../lan-host/server.js').fromFolder(root)));
  const sent = [];
  const session = { send: (p, type, d) => sent.push([p.id, type]), broadcast: (type, d, but) => sent.push([-but.id, type]) };
  /* upstairs in the blue house, asked from afar and then from inside */
  const home = await require('./surveys.js')('buildings.blueHouse -150,-450', -150, -450);
  world.surveyed(home);
  const floor = home.floors[1], v = floor.valuables[0];
  const inside = { ...require('../lan-host/dedicated/places.js').out(home.at, v.x, v.z), y: home.at.y + floor.y };
  const thing = ['buildings.blueHouse -150,-450/1', 0];
  world.actions.claim(session, { id: 2 }, thing, { x: -497, z: -150 });
  assert.deepStrictEqual(sent, []);
  world.actions.claim(session, { id: 2 }, thing, inside);
  world.actions.claim(session, { id: 3 }, thing, inside);
  assert.deepStrictEqual(sent, [[2, 'claim'], [-2, 'looted'], [3, 'looted']]);
  sent.length = 0;
  world.welcome(session, { id: 4 });
  assert.deepStrictEqual(sent.filter(s => !/bunker|spots|guns/.test(s[1])), [[4, 'clock'], [4, 'looted']]);
});

test('what friends took is there again once back alone', () => {
  const save = { robbed: {}, loot: [] };
  const RC = load(['js/loot.js', 'js/homes.js'], { window: { RC: {} }, THREE, console });
  RC.save = { load: () => save, save() {} };
  RC.models = {};
  RC.homes.add('1,2', 'street', { userData: { plan: { outline: [[0, 0], [1, 0], [1, 1], [0, 1]], front: {} } },
    updateMatrixWorld() {} });
  const thing = { object: { visible: true } };
  RC.homes.list[0].inside = { userData: { valuables: [thing] } };
  RC.loot.gone('1,2', 0);
  RC.homes.looted();
  assert.strictEqual(thing.object.visible, false);
  RC.loot.forget();
  RC.homes.looted();
  assert.strictEqual(thing.object.visible, true);
});
