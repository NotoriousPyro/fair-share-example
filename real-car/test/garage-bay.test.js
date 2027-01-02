/* node --test real-car/test/*.test.js — driving into the garage's open bay
 * stops the car and opens the workshop once; closing it lets him leave. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function town() {
  const ids = {}, keys = [];
  const ink = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : ink,
    apply: () => ink, set: () => true });
  function node() {
    const on = {};
    return { style: {}, children: [], appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { return c; },
      setAttribute() {}, classList: { add() {}, remove() {}, toggle() {} }, blur() {}, focus() {},
      getContext: () => ink, addEventListener(type, fn) { on[type] = fn; }, click() { on.click(); },
      set id(v) { ids[v] = this; } };
  }
  const context = { console, setTimeout: () => 0, clearTimeout() {}, innerWidth: 960, innerHeight: 540,
    matchMedia: () => ({ matches: false }), THREE, navigator: {},
    document: { createElement: node, body: node(), getElementById: id => ids[id] || null,
      addEventListener() {} },
    addEventListener(type, fn) { if (type === 'keydown') keys.push(fn); } };
  context.window = context.self = context;
  vm.createContext(context);
  ['data/pois.js', 'data/inputMap.js', 'data/tuning.js', 'tuning-parts.js', 'garage-paint.js',
    'workshop-session.js', 'garage.js'].forEach(f =>
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
  const RC = context.RC, save = { carParts: {}, ownedCars: [] };
  RC.save = { load: () => save, save() {}, wallet: () => 500 };
  RC.core = { input: { keys: {}, touch: {} }, scene: new THREE.Scene() };
  RC.car = { state: { pos: new THREE.Vector3(), speed: 0, heading: -Math.PI / 2 }, mesh: {} };
  RC.player = { state: { mode: 'driving', car: { kind: 'own', mesh: RC.car.mesh } } };
  RC.police = { state: { wanted: 0 } };
  const bay = RC.data.pois.garage.building, car = RC.car.state;
  const panel = () => ids['garage-panel'].style.display === 'block';
  /* metres east of the building's middle, in line with the open bay,
     nose east into it; dz shifts him sideways out of the bay */
  function at(dx, speed, seconds, dz) {
    car.pos.set(bay.x + dx, 0, bay.z - 2.9 + (dz || 0));
    car.speed = speed;
    for (let t = 0; t < (seconds || 1); t += 0.05) RC.garage.update(0.05);
  }
  let prevented = false;
  const press = (code, repeat, held) => {
    let stopped = false;
    prevented = false;
    keys.forEach(fn => fn(Object.assign({ code, repeat, preventDefault() { prevented = true; },
      stopImmediatePropagation() { stopped = true; } }, held)));
    return !stopped;
  };
  return { context, RC, car, at, panel, press, prevented: () => prevented, ids, save, close: () => ids['garage-close'].click() };
}

test('the forecourt, the threshold, an overshoot and the side do not open it', () => {
  const t = town();
  t.at(-9, 2);
  t.at(-4, 2);
  assert.ok(!t.panel());
  t.at(-4.2, 2);                       /* just the bumper over the threshold */
  assert.ok(!t.panel());
  assert.strictEqual(t.car.speed, 2, 'nothing takes the car at the threshold');
  t.at(6, 2);                           /* overshot: the nose is past the back wall */
  assert.ok(!t.panel());
  t.at(-2, 2, 1, 3);                    /* alongside the bay, not in it */
  assert.ok(!t.panel());
});

/* rolls him from one place to another, frame by frame, until something brakes him */
function roll(t, from, to, speed) {
  const step = Math.sign(to - from) * 0.2;
  t.at(from, speed, 0.05);
  for (let i = 1; i <= Math.round((to - from) / step); i++) {
    const braked = Math.abs(t.car.speed) < Math.abs(speed);
    t.at(from + i * step, braked ? t.car.speed : speed, 0.05);
    if (braked) { t.at(from + i * step, t.car.speed); return; }
  }
}

test('driving in from the forecourt opens it, nose or tail first, again after reversing out', () => {
  for (const [heading, speed] of [[-Math.PI / 2, 4], [Math.PI / 2, -4]]) {
    const t = town();
    t.car.heading = heading;
    for (let visit = 0; visit < 2; visit++) {
      roll(t, -12, -2, speed);
      assert.ok(t.panel(), 'visit ' + visit);
      t.close();
      roll(t, -2, -12, -speed);
    }
  }
});

test('stopping half way in spends nothing: pulling on into the marks opens it', () => {
  const t = town();
  roll(t, -12, -4, 4);
  t.at(-4, 0);
  assert.ok(!t.panel());
  roll(t, -4, -2, 4);
  assert.ok(t.panel());
});

test('through the marks too fast, braking inside them opens nothing', () => {
  const t = town();
  roll(t, -12, -1, 12);
  t.at(-1, 0);
  assert.ok(!t.panel());
});

test('a car that is not his own is served too, once driven in', () => {
  const t = town();
  t.RC.player.state.car = { kind: 'parked', mesh: { userData: {} } };
  t.at(-9, 4);
  t.at(-2, 4);
  assert.ok(t.panel());
});

test('parked across the bay, nothing takes the car', () => {
  const t = town();
  t.car.heading = 0;                   /* nose north, across the bay */
  t.at(-9, 4);
  t.at(-2, 4);
  assert.ok(!t.panel());
  assert.strictEqual(t.car.speed, 4);
});

test('reversing into the bay opens it too', () => {
  const t = town();
  t.car.heading = Math.PI / 2;         /* nose out, backing in over the door */
  t.at(-9, -4);
  t.at(-2, -4);
  assert.ok(t.panel());
  assert.strictEqual(t.car.speed, 0);
});

test('mounting a car already parked in the bay does not open it', () => {
  const t = town();
  t.at(-2, 12);                        /* in too fast: the visit is spent */
  assert.ok(!t.panel());
  t.car.speed = 0;                     /* parked there */
  t.RC.player.state.mode = 'foot';     /* he walks around... */
  t.RC.garage.update(0.05);
  t.RC.player.state.mode = 'driving';  /* ...and mounts it */
  t.at(-2, 0, 0.2);
  assert.ok(!t.panel());
});

test('pushed out while stopping, the controls come back', () => {
  const t = town();
  t.at(-9, 4);
  t.RC.core.input.keys.KeyW = true;
  t.at(-2.4, 4, 0.1);                  /* the stop has begun */
  assert.strictEqual(t.RC.core.input.keys.KeyW, false, 'the pedal is held off');
  t.at(-6, 2.8, 0.1);                  /* shoved back out of the bay */
  assert.strictEqual(t.RC.core.input.keys.KeyW, true, 'the pedal is his again');
  assert.strictEqual(t.car.speed, 2.8, 'and nothing brakes it');
  assert.ok(!t.panel());
});

test('E at the sign and on foot inside opens nothing', () => {
  const t = town();
  t.at(-9, 0);                         /* at the sign on the forecourt */
  assert.ok(t.press('KeyE', false), 'E is just a key again');
  assert.ok(!t.panel());
  t.RC.player.state.mode = 'foot';     /* on foot inside the bay */
  t.RC.player.state.pos = t.car.pos;
  t.at(-2, 0, 0.2);
  assert.ok(!t.panel());
  assert.ok(t.press('KeyE', false));
  assert.ok(!t.panel());
});

test('driving in stops the car and opens it once, on two visits', () => {
  const t = town();
  for (let visit = 0; visit < 2; visit++) {
    t.at(-9, 4);
    t.RC.core.input.keys.KeyW = true;
    t.at(-2, 4);
    assert.ok(t.panel(), 'visit ' + visit);
    assert.strictEqual(t.car.speed, 0);
    assert.ok(!t.RC.core.input.keys.KeyW, 'the held pedal is let go');
    t.close();
    t.at(-2, 0);
    assert.ok(!t.panel(), 'closed, it stays closed in the bay');
    t.at(-6, -3);
    t.at(-2, 3);
    assert.ok(!t.panel(), 'half way out and back is not a new visit');
    assert.strictEqual(t.car.speed, 3, 'and he has the car');
  }
});

test('a key held from before does not drive until it is pressed anew', () => {
  const t = town();
  t.at(-9, 4);
  t.at(-2, 4);
  assert.ok(!t.press('KeyW', true));
  t.close();
  assert.ok(!t.press('KeyW', true));
  assert.ok(t.press('KeyW', false));
  assert.ok(t.press('KeyW', true));
});

test('getting out with the workshop open leaves him free to walk', () => {
  const t = town();
  t.at(-9, 4);
  t.at(-2, 4);
  t.RC.player.state.mode = 'foot';
  t.RC.player.state.pos = t.car.pos;
  t.RC.garage.update(0.05);
  t.RC.core.input.keys.KeyW = true;
  t.RC.garage.update(0.05);
  assert.ok(t.RC.core.input.keys.KeyW);
});

test('coming too fast, nothing takes the car', () => {
  const t = town();
  t.at(-2, 12);
  assert.ok(!t.panel());
});

test('Esc shuts it; the old garage key does nothing', () => {
  const t = town();
  t.at(-9, 4);
  t.at(-2, 4);
  assert.ok(t.panel());
  assert.ok(!t.press('KeyE', false), 'E is swallowed while browsing');
  assert.ok(t.panel(), 'E does not shut it');
  assert.ok(!t.press('Escape', false), 'Esc goes no further');
  assert.ok(!t.panel());
  assert.ok(t.press('Escape', false), 'shut, Esc pauses as ever');
});

test('browsing, no key plays and the browser keeps its own', () => {
  const t = town();
  t.at(-9, 4);
  t.at(-2, 4);
  assert.ok(!t.press('KeyW', false) && t.prevented());
  for (const [code, held] of [['F5'], ['KeyR', { ctrlKey: true }], ['Minus', { metaKey: true }]]) {
    assert.ok(!t.press(code, false, held) && !t.prevented(), code);
  }
});

/* a sedan with its paint, a panel that comes off, and a window */
function sedan(t) {
  const mesh = new THREE.Group(), skin = new THREE.MeshStandardMaterial({ color: 0x9e2a2b });
  const glass = new THREE.MeshStandardMaterial({ color: 0x112233 });
  [['body-paint', skin], ['hood-body-paint', skin], ['glass', glass]].forEach(([name, material]) => {
    const part = new THREE.Mesh(new THREE.BoxGeometry(), material);
    part.name = name;
    mesh.add(part);
  });
  t.RC.car.mesh = mesh;
  t.RC.player.state.car.mesh = mesh;
  let money = 100, cleared = 0;
  t.RC.save.wallet = () => money;
  t.RC.save.spendWallet = n => n <= money && (money -= n, true);
  t.RC.garageSighting = { visit: () => ({ car: mesh, witnessed: t.witnessed, used: false }),
    respray: () => !t.witnessed && (cleared++, t.RC.police.state.wanted = 0, true) };
  return { skin, glass, money: () => money, cleared: () => cleared,
    click: id => t.ids[id].click() };
}

test('wanted: the bay takes the car for a respray and nothing else', () => {
  const t = town(), car = sedan(t);
  t.RC.police.state.wanted = 2;
  t.at(-9, 4);
  t.at(-2, 4);
  assert.ok(t.panel());
  assert.strictEqual(t.ids['garage-repair'] && t.ids['garage-condition'].hidden, true);
  car.click('garage-respray');
  assert.match(t.ids['garage-paint-outcome'].textContent, /^UNSEEN/);

  /* trying a colour costs nothing and is taken back */
  car.click('garage-swatch-1');
  assert.strictEqual(car.skin.color.getHex(), 0x1f3a68);
  car.click('garage-paint-cancel');
  car.click('garage-respray');
  car.click('garage-swatch-2');
  t.close();
  assert.strictEqual(car.skin.color.getHex(), 0x9e2a2b);
  assert.deepStrictEqual([car.money(), car.cleared()], [100, 0]);

  t.at(-2, 0);
  t.at(-9, 0, 0.2);                    /* out to the clear: the bay re-arms */
  t.at(-2, 4);                         /* in again: it opens by itself */
  assert.ok(t.panel(), 'the second drive-in opens it');
  car.click('garage-respray');
  car.click('garage-paint-buy');          /* the colour it has */
  assert.strictEqual(car.money(), 100);
  car.click('garage-swatch-1');
  car.click('garage-paint-buy');
  assert.deepStrictEqual([car.money(), car.cleared()], [40, 1]);
  assert.strictEqual(car.skin.color.getHex(), 0x1f3a68);
  assert.strictEqual(car.glass.color.getHex(), 0x112233);
  assert.strictEqual(t.save.garage.paint, 0x1f3a68);

  car.click('garage-respray');            /* not enough for another */
  car.click('garage-swatch-2');
  car.click('garage-paint-buy');
  t.close();
  assert.deepStrictEqual([car.money(), car.skin.color.getHex()], [40, 0x1f3a68]);
});

test('spotted: he is told before paying, and the stars stay', () => {
  const t = town(), car = sedan(t);
  t.witnessed = true;
  t.RC.police.state.wanted = 1;
  t.at(-9, 4);
  t.at(-2, 4);
  car.click('garage-respray');
  assert.match(t.ids['garage-paint-outcome'].textContent, /^SPOTTED/);
  car.click('garage-swatch-3');
  car.click('garage-paint-buy');
  assert.deepStrictEqual([car.skin.color.getHex(), t.RC.police.state.wanted], [0xd9a514, 1]);
});

test('the saved colour comes back on his own car', () => {
  const t = town(), car = sedan(t);
  t.save.garage = { paint: 0x5b3a78 };
  t.at(-20, 0, 0.1);
  assert.strictEqual(car.skin.color.getHex(), 0x5b3a78);
});

test('the running gear is shown by where the workshop camera is, not the chase camera before it', () => {
  const t = town(), calls = [];
  t.RC.workshopCamera = { update: () => calls.push('camera'), reset() {}, close() {} };
  t.RC.models = { workshopRunningGear: { update: () => calls.push('gear') } };
  t.at(-9, 4);
  t.at(-2, 4);
  assert.ok(t.panel());
  calls.length = 0;
  t.RC.garage.update(0.05);
  assert.deepStrictEqual(calls, ['camera', 'gear']);
});

/* the workshop building itself, standing where the town has it */
function withShell() {
  const t = town();
  ['building-parts', 'business-parts', 'town-garage'].forEach(name => loadScript.run(
    fs.readFileSync(path.join(__dirname, '..', 'js', 'models', name + '.js'), 'utf8'), t.context));
  const shell = t.RC.models.buildings.townGarage(), at = t.RC.data.pois.garage.building;
  shell.position.set(at.x, 0, at.z);
  shell.rotation.y = -Math.PI / 2;
  shell.updateMatrixWorld(true);
  t.RC.core.scene.add(shell);
  const front = t.RC.buildingParts.register(shell).faces.find(f => f.alongX && f.out > 0);
  /* knock out the front wall between two places along it */
  t.strike = (x0, x1) => t.RC.buildingParts.hit(shell, { x0, x1, z0: front.plane - 0.1, z1: front.plane + 0.1 });
  t.mend = () => t.RC.buildingParts.mend(shell);
  t.driveIn = () => { t.at(-9, 4); t.at(-2, 4); };
  return t;
}

test('a broken office window leaves the workshop bay open', () => {
  const t = withShell();
  t.strike(-7.6, -7.2);
  t.driveIn();
  assert.ok(t.panel());
});

test('with a bay pier down it stays shut, and opens again once mended', () => {
  for (const [x0, x1] of [[-5.9, -5.05], [-0.75, -0.05]]) {
    const t = withShell();
    t.strike(x0, x1);
    t.driveIn();
    assert.ok(!t.panel(), 'pier at ' + x0);
    assert.strictEqual(t.car.speed, 4, 'nothing takes the car');
    t.mend();
    t.driveIn();
    assert.ok(t.panel(), 'mended');
  }
});

test('a pier knocked out while he is stopping gives the controls back', () => {
  const t = withShell();
  t.at(-9, 4);
  t.RC.core.input.keys.KeyW = true;
  t.at(-2.4, 4, 0.1);
  t.strike(-5.9, -5.05);
  t.at(-2.4, 2.8, 0.1);
  assert.strictEqual(t.RC.core.input.keys.KeyW, true);
  assert.strictEqual(t.car.speed, 2.8);
  assert.ok(!t.panel());
});

test('the bay blown down shuts the open workshop and drops the tried colour', () => {
  const t = withShell(), car = sedan(t);
  let down = false;
  t.RC.buildingDamage = { fallenAt: () => down };
  t.driveIn();
  car.click('garage-swatch-1');
  down = true;
  t.RC.garage.update(0.05);
  assert.ok(!t.panel());
  assert.deepStrictEqual([car.skin.color.getHex(), car.money()], [0x9e2a2b, 100]);
  down = false;
  t.at(-9, 0, 0.2);
  t.driveIn();
  assert.ok(t.panel(), 'rebuilt, a fresh drive in opens it');
});
