'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

/* one machine of a game, with the real three.js and module */
function machine(id, role, wire, save = {}) {
  const on = {}, got = [];
  const at = { x: 0, y: 0, z: 0 };
  const context = vm.createContext({
    performance: { now: () => 5000 },
    document: { createElement: () => ({ getContext: () => ({ fillRect() {}, fillText() {} }) }) }
  });
  context.window = context;
  loadScript.run(read('js/vendor/three.min.js'), context);
  context.RC = {
    save: { load: () => save, save() {} },
    car: { groundHeight: () => 0 },
    player: { state: { mode: 'foot', pos: at } },
    homes: {},
    lan: {
      id, role, seed: 7,
      define() {},
      on: (type, f) => { on[type] = f; },
      send: (type, data) => wire.push({ type, data })
    },
    weapons: { addAmmo: (kind, n) => { got.push([kind, n]); return n; }, ammoRoom: () => 99 }
  };
  loadScript.run(read('js/ammo-caches.js'), context);
  const caches = context.RC.ammoCaches;
  if (id) caches.init();
  return { RC: context.RC, caches, on, got, at, save,
    frame: () => caches.update(0.016, new context.THREE.Scene()) };
}

test('each game hides them elsewhere, friends see the same ones', () => {
  const caches = machine(0, null, []).caches;
  const a = caches.layout(7), b = caches.layout(8);
  assert.strictEqual(JSON.stringify(a), JSON.stringify(caches.layout(7)));
  assert.notStrictEqual(JSON.stringify(a), JSON.stringify(b));
  for (let seed = 1; seed < 200; seed++) {
    const list = caches.layout(seed);
    assert.strictEqual(list.length, 15);
    assert.strictEqual(new Set(list.map(c => c.id)).size, 15);
  }
});

test('walking onto one empties it, until a new game or the page is opened again', () => {
  const one = machine(0, null, []);
  one.frame();
  const c = one.caches.list()[0];
  Object.assign(one.at, { x: c.x, z: c.z });
  one.frame();
  one.frame();
  assert.deepStrictEqual(one.got, [[c.kind, one.caches.KINDS[c.kind].count]]);
  assert.strictEqual(one.caches.list()[0].taken, true);
  /* the rounds are not saved, so the next visit finds the can full again */
  const later = machine(0, null, [], one.save);
  later.frame();
  assert.strictEqual(JSON.stringify(later.caches.list()[0]), JSON.stringify({ ...c, taken: false }));
  delete one.save.ammoCaches;                       /* New game */
  Object.assign(one.at, { x: 0, z: 0 });
  one.frame();
  assert.ok(one.caches.list().every(o => !o.taken));
});

test('in a LAN game the host gives each cache to one player only', () => {
  const wire = [];
  const host = machine(1, 'host', wire), guest = machine(2, 'guest', wire);
  host.frame();
  guest.frame();
  const c = guest.caches.list()[0];
  host.RC.lanMotion = { player: () => ({ x: c.x, z: c.z }) };
  Object.assign(guest.at, { x: c.x, z: c.z });
  guest.frame();
  assert.strictEqual(wire[0].type, 'cachetake');
  assert.strictEqual(guest.got.length, 0, 'not before the host says so');
  host.on.cachetake(c.id, 2);
  host.on.cachetake(c.id, 3);
  assert.strictEqual(wire.filter(m => m.type === 'cachegone').length, 1);
  guest.on.cachegone(Array.from(wire[1].data));
  assert.strictEqual(guest.got.length, 1);
  assert.strictEqual(host.got.length, 0);
  assert.strictEqual(host.caches.list()[0].taken, true);
});
