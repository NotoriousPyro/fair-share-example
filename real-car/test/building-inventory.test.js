/* node --test real-car/test/building-inventory.test.js — the town as the game
 * builds it: whatever stands in it with a floor plan or a wall construction is
 * on the damage path and in the building registry. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/* what only a person at a screen needs */
const SHELL = /^js\/(loading|first-draw|app|intro|credits|lan\/qr)\.js$/;

/* anything asked of it is there, does nothing and counts as nought */
function nothing() {
  const kept = {};
  return new Proxy(function () {}, {
    get(t, key) {
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === Symbol.iterator) return function* () {};
      if (key === 'then') return undefined;
      if (key === 'length') return kept.length || 0;
      if (!(key in kept)) kept[key] = key === 'data' ? new Uint8ClampedArray(65536) : nothing();
      return kept[key];
    },
    set(t, key, value) { kept[key] = value; return true; },
    apply: () => nothing(),
    construct: () => nothing()
  });
}

/* every script of index.html, and the world they build */
function town() {
  const page = { console: { log() {}, info() {}, debug() {}, warn() {}, error() {} },
    performance, atob, btoa, document: nothing(), screen: nothing(),
    navigator: { userAgent: 'test' }, location: { search: '', href: '', hash: '', protocol: 'file:' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, Image: function () { return nothing(); },
    Audio: function () { return nothing(); }, fetch: () => new Promise(() => {}),
    innerWidth: 800, innerHeight: 600, devicePixelRatio: 1 };
  page.window = page.self = page;
  vm.createContext(page);
  const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
  for (const [, name] of read('index.html').matchAll(/(?:data-src|src)="(js\/[^"]+)"/g)) {
    if (SHELL.test(name)) continue;
    vm.runInContext(read(name), page, { filename: name });
    /* painting the surfaces pixel by pixel takes minutes, and none is seen */
    if (name === 'js/textures.js') page.RC.textures = nothing();
  }
  const { RC, THREE } = page;
  RC.app = { getState: () => 'play', setState() {} };
  RC.headless = true;
  const scene = new THREE.Scene();
  RC.core.scene = scene;
  RC.world.init(scene);
  return { RC, THREE, scene };
}

test('every building of the built town takes damage and is registered', () => {
  const { RC, scene } = town();
  /* the part of a building that damage is kept for: itself or what holds it;
     the town garage is hit wall by wall */
  const covered = object => {
    for (let o = object; o; o = o.parent) {
      if (o.name === 'town-garage' || RC.buildingDamage.covers(o)) return o;
    }
  };
  const uncovered = new Set(), unregistered = new Set();
  let seen = 0;
  scene.traverse(object => {
    const data = object.userData;
    if (!(data.plan && data.plan.outline) && !data.construction) return;
    seen++;
    const body = covered(object);
    if (!body) uncovered.add(object.name);
    else if (body.name !== 'town-garage' && RC.buildingRegistry.idOf(body) < 0) unregistered.add(body.name);
  });
  assert.ok(seen > 200, 'the town was built: ' + seen);
  assert.deepStrictEqual([...uncovered], []);
  assert.deepStrictEqual([...unregistered], []);
});
