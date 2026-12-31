'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

/* the real HUD on a page whose elements take anything and do nothing */
function hud() {
  const byId = {};
  const element = () => {
    const own = { style: { setProperty() {} }, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, children: [] };
    own.appendChild = own.insertBefore = c => { own.children.push(c); if (c.id) byId[c.id] = c; return c; };
    return new Proxy(own, { get: (t, k) => k in t ? t[k] : typeof k === 'symbol' ? undefined : () => element(),
      set: (t, k, v) => { t[k] = v; if (k === 'id') byId[v] = t; return true; } });
  };
  const body = element();
  let state = 'play', seen = false;
  const game = vm.createContext({ console, setTimeout, navigator: {}, addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }), MutationObserver: class { observe() {} },
    document: { body, createElement: element, createElementNS: element, addEventListener() {},
      getElementById: id => byId[id] || null, querySelector: () => null } });
  game.window = game;
  game.RC = { satnavUI: { bind() {} }, app: { getState: () => state, setState: s => { state = s; } },
    audio: { engine() {}, isMuted: () => false }, core: { input: { keys: {}, touch: {} } },
    data: { police: { maxStars: 5 }, pois: {} },
    save: { load: () => ({ controlsSeen: seen }), markControlsSeen: () => { seen = true; } } };
  ['data/inputMap', 'hud'].forEach(n =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', n + '.js'), 'utf8'), game));
  game.RC.hud.init();
  return { game, byId };
}

test('pausing closes the controls card', () => {
  const { game, byId } = hud();
  game.RC.hud.openControls();
  assert.strictEqual(byId['controls-overlay'].style.display, 'flex');
  game.RC.hud.togglePause();
  assert.strictEqual(byId['pause-menu'].style.display, 'flex');
  assert.strictEqual(byId['controls-overlay'].style.display, 'none');
});
