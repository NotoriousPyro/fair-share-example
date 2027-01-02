/* node --test real-car/test/*.test.js — the dash names the gun he leans
 * out with, and the controls guide explains aiming from the car on both
 * the computer and the phone. */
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
    setAttribute(k, v) { if (k === 'class') String(v).split(/\s+/).filter(Boolean).forEach(n => classes.add(n)); },
    getAttribute() { return null; }, removeAttribute() {},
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

function game(options) {
  options = options || {};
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
  const ammo = options.ammo || { reloading: false, reserve: 24, mag: 12, magSize: 12 };
  const base = {
    data: { inputMap: { keys: {}, touch: new Proxy({}, { get: () => ({ x: 0, y: 0, w: 0.1, h: 0.1 }) }) },
      police: { maxStars: 5 }, pois: {} },
    save: { wallet: () => 200, load: () => ({ controlsSeen: true }) },
    loot: { totalValue: () => 0 },
    app: { getState: () => 'play' },
    player: { state: { mode: 'driving', pos: { x: 0, z: 0 } } },
    car: { state: { pos: { x: 0, z: 0 }, speed: 0, rpm: 800, gear: 1 } },
    camera: { getMode: () => options.mode ? options.mode() : 'chase', cancelDrag() {}, setMode() {} },
    combatInput: { unarmed: false },
    cheats: { infiniteAmmo: false },
    driveBy: options.driveBy === undefined ? null : options.driveBy,
    weapons: { state: { equipped: options.equipped !== false },
      ammoState: () => ammo, canAct: () => true }
  };
  const RC = new Proxy(base, { get(t, k) { return k in t ? t[k] : deepStub(); } });
  const context = {
    document, console, innerWidth: options.phone ? 400 : 1280, innerHeight: 720,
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

/* the ammo box: the gear-box whose label span reads 'Ammo' until a gun
   in hand renames it */
function findAmmoBox(root) {
  if ((root.className || '').split(/\s+/).indexOf('gear-box') >= 0 &&
      root.children[0] && (root.children[0].className || '').split(/\s+/).indexOf('gear-label') >= 0 &&
      root.children.length > 1 && (root.children[1].className || '').split(/\s+/).indexOf('gear') >= 0 &&
      root.children[0].textContent !== 'Cash') return root;
  for (const c of root.children || []) {
    const f = findAmmoBox(c);
    if (f) return f;
  }
  return null;
}

/* every control row of one guide section, as 'Name: desc' lines */
function guideRows(root, section) {
  let head = null;
  (function find(n) {
    if (head) return;
    if (n.tagName === 'H2' && n.textContent === section) { head = n; return; }
    (n.children || []).forEach(find);
  })(root);
  if (!head || !head.parentNode) return [];
  const rows = [];
  head.parentNode.children.forEach(c => {
    if ((c.className || '').split(/\s+/).indexOf('control-row') >= 0) {
      rows.push(c.children.map(x => x.textContent).join(': '));
    }
  });
  return rows;
}

test('the dash names the gun he leans out with, and its own rounds', () => {
  const g = game({ driveBy: { active: true, weapon: () => 'pistol' } });
  const box = findAmmoBox(g.body);
  assert.ok(box, 'the ammo readout is built');
  g.RC.hud.update(g.RC.car.state);
  assert.strictEqual(box.children[0].textContent, 'Pistol');
  assert.strictEqual(box.children[1].textContent, '12/24');

  const smg = game({
    driveBy: { active: true, weapon: () => 'smg' },
    ammo: { reloading: false, reserve: 90, mag: 30, magSize: 30 }
  });
  const smgBox = findAmmoBox(smg.body);
  smg.RC.hud.update(smg.RC.car.state);
  assert.strictEqual(smgBox.children[0].textContent, 'SMG');
  assert.strictEqual(smgBox.children[1].textContent, '30/90');
});

test('not leaning out, the readout keeps its plain label', () => {
  const g = game({ driveBy: { active: false, weapon: () => 'pistol' } });
  const box = findAmmoBox(g.body);
  g.RC.hud.update(g.RC.car.state);
  assert.strictEqual(box.children[0].textContent, 'Ammo');
  assert.strictEqual(box.children[1].textContent, '12/24');
});

test('reloading still says Reloading while leaning out', () => {
  const g = game({
    driveBy: { active: true, weapon: () => 'smg' },
    ammo: { reloading: true, reserve: 90, mag: 0, magSize: 30 }
  });
  const box = findAmmoBox(g.body);
  g.RC.hud.update(g.RC.car.state);
  assert.strictEqual(box.children[0].textContent, 'Reloading');
});

test('the guide explains aiming from the car on the computer and the phone', () => {
  const g = game();
  const computer = guideRows(g.body, 'Computer').join('\n');
  assert.ok(/Aim: Hold right mouse: on foot to aim, driving to lean out/.test(computer),
    'the computer Aim row names the drive-by hold');
  assert.ok(/Punch \/ fire: Left click fires, on foot and from the car/.test(computer),
    'the fire row names shooting from the car');
  assert.ok(/Weapon wheel: .*Driving: Q switches pistol and SMG/.test(computer),
    'the wheel row names Q in a car');
  const phone = guideRows(g.body, 'Phone').join('\n');
  assert.ok(/Aim: Aim button: tap on foot; driving, hold to lean out and shoot, tap to switch gun/.test(phone),
    'the phone Aim row names hold and tap');
  assert.ok(/Look around: Drag the road view to look around, pinch to zoom/.test(phone),
    'the phone look row names drag and pinch');
  assert.ok(/Fire: Fire button: on foot, and from the car while aiming/.test(phone),
    'the phone Fire row names shooting from the car');
});

function findByClass(root, name) {
  if ((root.className || '').split(/\s+/).indexOf(name) >= 0) return root;
  for (const c of root.children || []) {
    const f = findByClass(c, name);
    if (f) return f;
  }
  return null;
}

test('the speedometer is off for the whole cockpit view and back in chase', () => {
  let mode = 'chase';
  const g = game({ mode: () => mode });
  const speedo = findByClass(g.body, 'speedo');
  const off = () => speedo.classList.contains('in-cockpit');
  for (const [view, hidden] of [['chase', false], ['cockpit', true], ['cockpit', true], ['chase', false]]) {
    mode = view;
    g.RC.hud.update(g.RC.car.state);
    assert.strictEqual(off(), hidden, view);
  }
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'style.css'), 'utf8');
  assert.ok(/\.speedo\.in-cockpit\s*\{[^}]*display:\s*none/.test(css), 'style.css hides it');
});

/* the action button by id, walking the built DOM */
function findById(root, id) {
  if (root.id === id) return root;
  for (const c of root.children || []) {
    const found = findById(c, id);
    if (found) return found;
  }
  return null;
}

test('a waiting giver offer shows on the phone action button', () => {
  const g = game({ phone: true });
  const RC = g.RC;
  /* no other control owns the interact key here */
  RC.jobs = null; RC.legacyShopRooms = null; RC.dealership = null;
  RC.fenceShop = null; RC.burglary = null; RC.bankRobbery = null; RC.gardenBoundaries = null;
  let offer = { text: 'hear the job offer', button: 'Offer' };
  RC.missions = { prompt: () => offer };
  RC.hud.update(RC.car.state);
  const btn = findById(g.body, 'btn-buy');
  assert.ok(btn, 'the action button is built');
  assert.notStrictEqual(btn.style.display, 'none', 'the button shows for the offer');
  /* the harness querySelector answers a cached node per selector: that is
     where hud.js writes the label */
  assert.strictEqual(btn._qs['.pedal-label'].textContent, 'Offer', 'the button names the offer');
  assert.strictEqual(RC.hud.ownsInteract(), 'giver', 'the giver owns the interact key');
  offer = null;
  RC.hud.update(RC.car.state);
  assert.strictEqual(btn.style.display, 'none', 'no offer, no button');
  assert.strictEqual(RC.hud.ownsInteract(), null, 'nothing owns the key');
});
