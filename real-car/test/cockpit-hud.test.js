/* node --test real-car/test/cockpit-hud.test.js — the HUD speedometer stays
 * off for the whole cockpit view: the road-car camera mode alone decides,
 * not the cluster's frame-by-frame readability signal, and chase restores
 * the gauge at once. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('vm');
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
    setAttribute(k, v) { if (k === 'class') String(v).split(/\s+/).filter(Boolean).forEach(n => classes.add(n)); },
    getAttribute() { return null; }, removeAttribute() {},
    appendChild(c) { c.parentNode = e; e.children.push(c); return c; },
    get firstChild() { return e.children[0] || null; },
    insertBefore(c, ref) { c.parentNode = e; const i = ref ? e.children.indexOf(ref) : 0; e.children.splice(i < 0 ? 0 : i, 0, c); return c; },
    removeChild(c) { const i = e.children.indexOf(c); if (i >= 0) e.children.splice(i, 1); c.parentNode = null; return c; },
    querySelector() { return null; },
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

function game() {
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
  const world = { mode: 'chase', readable: false };
  const base = {
    data: { inputMap: { keys: {}, touch: new Proxy({}, { get: () => ({ x: 0, y: 0, w: 0.1, h: 0.1 }) }) },
      police: { maxStars: 5 }, pois: {} },
    save: { wallet: () => 200, load: () => ({ controlsSeen: true }) },
    app: { getState: () => 'play' },
    player: { state: { mode: 'driving', pos: { x: 0, z: 0 } } },
    car: { state: { pos: { x: 0, z: 0 }, speed: 0, rpm: 800, gear: 1 } },
    camera: { getMode: () => world.mode, cancelDrag() {}, setMode() {} },
    models: { cockpit: { get digitalSpeedVisible() { return world.readable; } } },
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
  return { RC: context.RC, body, world };
}

function findByClass(root, name) {
  if ((root.className || '').split(/\s+/).indexOf(name) >= 0) return root;
  for (const c of root.children || []) {
    const f = findByClass(c, name);
    if (f) return f;
  }
  return null;
}

test('the speedometer is off for the whole cockpit view, signal or not', () => {
  const g = game();
  const speedo = findByClass(g.body, 'speedo');
  assert.ok(speedo, 'the speedometer is built');
  const off = () => speedo.classList.contains('in-cockpit');

  g.RC.hud.update(g.RC.car.state);
  assert.ok(!off(), 'chase view shows the gauge');

  g.world.mode = 'cockpit';
  g.world.readable = true;                    /* the cluster digital speed reads */
  g.RC.hud.update(g.RC.car.state);
  assert.ok(off(), 'cockpit hides the gauge while the cluster reads');

  /* the readability signal changes frame by frame (shake, angle, a spoke);
     the gauge stays off through every change while the mode holds */
  for (const readable of [false, true, false, false, true]) {
    g.world.readable = readable;
    g.RC.hud.update(g.RC.car.state);
    assert.ok(off(), 'still off with digitalSpeedVisible=' + readable);
  }

  g.world.mode = 'chase';
  g.RC.hud.update(g.RC.car.state);
  assert.ok(!off(), 'chase restores the gauge on the next frame');

  g.world.mode = 'cockpit';
  g.world.readable = false;
  g.RC.hud.update(g.RC.car.state);
  assert.ok(off(), 'back in cockpit it is off again at once');
});

test('the class the gauge hides by is the one the stylesheet hides', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(/\.speedo\.in-cockpit\s*\{[^}]*display:\s*none/.test(css),
    'style.css hides .speedo.in-cockpit');
  assert.ok(!/in-cluster/.test(css), 'the old readability-driven class is gone');
});

/* The stylesheet check guards the class name: if the hide moves to
   another class, this test fails until the CSS follows. */
