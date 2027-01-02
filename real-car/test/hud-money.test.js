/* node --test real-car/test/hud-money.test.js — the dash cash and loot
 * readouts group their digits, so seven-digit money stays readable. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* a callable any-object: unknown RC modules answer every call and read */
function deepStub() {
  const fn = function () { return stub; };
  const stub = new Proxy(fn, {
    get(t, k) {
      if (k === Symbol.toPrimitive || k === 'valueOf') return () => 0;
      if (k === 'toString') return () => '';
      if (k === 'length') return 0;
      return stub;
    },
    set() { return true; },
    apply() { return stub; }
  });
  return stub;
}

function node(tag) {
  const classes = new Set();
  const e = {
    tagName: (tag || 'div').toUpperCase(), id: '', style: { setProperty() {} },
    textContent: '', children: [], parentNode: null,
    classList: {
      add(...n) { n.forEach(x => classes.add(x)); },
      remove(...n) { n.forEach(x => classes.delete(x)); },
      contains(n) { return classes.has(n); },
      toggle(n, f) { const on = f === undefined ? !classes.has(n) : !!f; if (on) classes.add(n); else classes.delete(n); return on; }
    },
    setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
    appendChild(c) { c.parentNode = e; e.children.push(c); return c; },
    get firstChild() { return e.children[0] || null; },
    insertBefore(c, ref) { c.parentNode = e; const i = ref ? e.children.indexOf(ref) : 0; e.children.splice(i < 0 ? 0 : i, 0, c); return c; },
    removeChild(c) { const i = e.children.indexOf(c); if (i >= 0) e.children.splice(i, 1); c.parentNode = null; return c; },
    querySelector(sel) { e._qs = e._qs || {}; return e._qs[sel] || (e._qs[sel] = node('div')); },
    querySelectorAll() { return []; },
    addEventListener() {}, removeEventListener() {},
    getContext() { return deepStub(); },
    getBoundingClientRect() { return { x: 0, y: 0, width: 100, height: 100, top: 0, left: 0 }; },
    toDataURL() { return ''; }
  };
  Object.defineProperty(e, 'className', {
    get() { return Array.from(classes).join(' '); },
    set(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach(n => classes.add(n)); }
  });
  return e;
}

function game(wallet, lootWorth, mode) {
  const body = node('body');
  const els = {};
  const document = {
    body,
    createElement: node,
    createElementNS: (ns, tag) => node(tag),
    getElementById(id) { return id === 'quest-card' ? null : (els[id] || (els[id] = node('div'))); },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {}
  };
  const base = {
    data: { inputMap: { keys: {}, touch: new Proxy({}, { get: () => ({ x: 0, y: 0, w: 0.1, h: 0.1 }) }) },
      police: { maxStars: 5 }, pois: {} },
    save: { wallet: () => wallet, load: () => ({ controlsSeen: true }) },
    loot: { totalValue: () => lootWorth },
    app: { getState: () => 'play' },
    player: { state: { mode: mode || 'driving', pos: { x: 0, z: 0 } } },
    car: { state: { pos: { x: 0, z: 0 }, speed: 0, rpm: 800, gear: 1 } },
    camera: { getMode: () => 'chase', cancelDrag() {}, setMode() {} },
    combatInput: { unarmed: false },
    weapons: { state: { equipped: false },
      ammoState: () => ({ reloading: false, reserve: 0, mag: 0, magSize: 12 }), canAct: () => false }
  };
  const RC = new Proxy(base, { get(t, k) { return k in t ? t[k] : deepStub(); } });
  const context = {
    document, console, innerWidth: 1280, innerHeight: 720,
    navigator: { maxTouchPoints: 0 },
    performance: { now: () => 0 },
    requestAnimationFrame() {}, cancelAnimationFrame() {},
    addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    RC
  };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'hud.js'), 'utf8'), context);
  context.RC.hud.init();
  return { RC: context.RC, body };
}

function findById(root, id) {
  if (root.id === id) return root;
  for (const c of root.children || []) {
    const f = findById(c, id);
    if (f) return f;
  }
  return null;
}

function findBox(root, label) {
  if ((root.className || '').split(/\s+/).indexOf('gear-box') >= 0 &&
      root.children[0] && root.children[0].textContent === label) return root;
  for (const c of root.children || []) {
    const f = findBox(c, label);
    if (f) return f;
  }
  return null;
}

test('the dash cash readout groups the digits of the wallet', () => {
  let wallet = 2000200;
  const g = game(wallet, 0);
  const cash = findById(g.body, 'cash-value');
  assert.ok(cash, 'the cash readout is built');
  g.RC.save.wallet = () => wallet;
  g.RC.hud.update(g.RC.car.state);
  assert.strictEqual(cash.textContent, '$2,000,200');
  wallet = 200;
  g.RC.hud.update(g.RC.car.state);
  assert.strictEqual(cash.textContent, '$200', 'small sums stay plain');
  wallet = 22325;
  g.RC.hud.update(g.RC.car.state);
  assert.strictEqual(cash.textContent, '$22,325');
});

test('the loot readout groups its digits on foot and hides when empty', () => {
  const g = game(200, 1234567, 'foot');
  const box = findBox(g.body, 'Loot');
  assert.ok(box, 'the loot readout is built');
  g.RC.hud.update(g.RC.car.state);
  assert.strictEqual(box.children[1].textContent, '$1,234,567');
  assert.strictEqual(box.style.display, '');
  const empty = game(200, 0, 'foot');
  const box2 = findBox(empty.body, 'Loot');
  empty.RC.hud.update(empty.RC.car.state);
  assert.strictEqual(box2.style.display, 'none', 'no loot, no readout');
});
