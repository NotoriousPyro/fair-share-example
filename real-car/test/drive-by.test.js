/* node --test real-car/test/*.test.js — aiming from the driver's window,
 * with the mouse and with the compact phone button. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function game(options) {
  options = options || {};
  const touch = !!options.touch;
  const on = {}, canvas = {}, car = new THREE.Group(), buttons = {}, timers = [], flashes = [];
  const state = { mode: 'driving', car: { kind: 'own' } };
  let owned = true, app = 'play', free = 1, ground = 0;
  const camera = new THREE.PerspectiveCamera();
  const RC = {
    app: { getState: () => app }, core: { scene: new THREE.Scene(), renderer: { domElement: canvas } },
    player: { state, body: { rig: {} } }, car: { state: { heading: 0 }, exposedCabin: () => car, mesh: car, groundHeight: () => ground },
    camera: { camera, freeShare: () => free, update() { camera.position.set(0, 3, 6); camera.lookAt(0, 1, 0); } },
    weapons: { state: { equipped: true, dropped: false }, canAct: () => true, carried: () => owned, flashTexture: () => null },
    hud: { flash: t => flashes.push(t) },
    models: { driveByArm: { points: () => ({ window: new THREE.Vector3(-0.8, 1.2, 0),
      shoulder: new THREE.Vector3(-0.45, 1.01, 0) }) },
      pistol: () => gun(), extraWeapons: { make: () => gun() } }
  };
  function gun() {
    const g = new THREE.Group(), muzzle = new THREE.Object3D();
    muzzle.position.z = -0.2;
    g.add(muzzle);
    g.userData = { muzzle, grips: { right: new THREE.Vector3() } };
    return g;
  }
  function element() {
    const classes = new Set();
    return { style: {}, listeners: {}, textContent: '', id: '',
      classList: {
        add(c) { classes.add(c); }, remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, f) { const on = f === undefined ? !classes.has(c) : !!f; if (on) classes.add(c); else classes.delete(c); return on; }
      },
      setAttribute() {}, setPointerCapture() {},
      addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); } };
  }
  const body = { appendChild(el) { if (el.id) buttons[el.id] = el; } };
  const window = { RC, addEventListener: (t, f) => (on[t] = on[t] || []).push(f) };
  if (touch) {
    window.innerWidth = 390;
    window.navigator = { maxTouchPoints: 1 };
  }
  const sandbox = { window, RC, THREE, performance, document: { createElement: element, body },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {} };
  const context = vm.createContext(sandbox);
  ['projectile-collision', 'drive-by-clearance', 'drive-by'].forEach(name => loadScript.run(
    fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), context));
  const fire = (type, e) => (on[type] || []).forEach(f => f(Object.assign(
    { pointerType: 'mouse', target: canvas, preventDefault() {} }, e)));
  /* a finger on the compact aim button, and its lift anywhere */
  const press = id => {
    const b = buttons['btn-drive-aim'];
    (b.listeners.pointerdown || []).forEach(f => f(
      { pointerType: 'touch', pointerId: id, target: b, preventDefault() {} }));
  };
  const lift = (id, type) => {
    type = type || 'pointerup';
    const e = { pointerType: 'touch', pointerId: id, type, target: canvas, preventDefault() {} };
    (on[type] || []).forEach(f => f(e));
    const b = buttons['btn-drive-aim'];
    ((b && b.listeners[type]) || []).forEach(f => f(e));
  };
  const frames = n => { for (let i = 0; i < n; i++) RC.camera.update(0.05, {}); };
  return { RC, camera, fire, frames, state, canvas, flashes, buttons,
    menu: s => { app = s; }, lose: () => { owned = false; },
    button: () => buttons['btn-drive-aim'], press, lift, wall: share => { free = share; }, bank: height => { ground = height; },
    runTimers: () => { timers.splice(0).forEach(t => t.fn()); } };
}

test('holding the right button goes to the window, and letting go gives the view back', () => {
  const g = game();
  g.frames(2);
  const usual = g.camera.position.clone();
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  assert.ok(g.RC.driveBy.active && g.camera.position.distanceTo(usual) > 3);
  const shot = g.RC.driveBy.shot();
  assert.strictEqual(shot.weapon, 'pistol');
  assert.ok(shot.from.distanceTo(shot.window) < 0.6, 'from the barrel at the window');
  /* the aim keeps its direction in the world while the car turns */
  g.RC.car.state.heading = 1.2;
  g.frames(1);
  assert.ok(g.RC.driveBy.aim().distanceTo(shot.aim) < 1e-9);
  g.fire('pointermove', { button: -1, buttons: 2, movementX: 600 });
  assert.ok(g.RC.driveBy.aim().angleTo(shot.aim) > 1);
  g.fire('pointerup', { button: 2, buttons: 0 });
  g.frames(10);
  assert.ok(!g.RC.driveBy.active && g.camera.position.distanceTo(usual) < 1e-6);
  assert.strictEqual(g.RC.driveBy.shot(), null);
});

test('Q takes only a gun he owns; a menu, getting out or a motorbike end the aim', () => {
  const g = game();
  g.fire('keydown', { code: 'KeyQ' });
  assert.strictEqual(g.RC.driveBy.weapon(), 'smg');
  g.lose();
  assert.strictEqual(g.RC.driveBy.weapon(), 'pistol');
  for (const end of [() => g.menu('pause'), () => { g.state.mode = 'foot'; },
    () => { g.state.car = { kind: 'motorbike' }; }]) {
    g.menu('play');
    g.state.mode = 'driving';
    g.state.car = { kind: 'own' };
    g.fire('pointerdown', { button: 2, buttons: 2 });
    g.frames(2);
    assert.ok(g.RC.driveBy.active);
    end();
    g.frames(1);
    assert.ok(!g.RC.driveBy.active);
  }
});

test('on a phone, holding the compact button leans out and releasing lowers it', () => {
  const g = game({ touch: true });
  g.frames(2);
  const b = g.button();
  assert.ok(b, 'the compact aim button is built');
  assert.strictEqual(b.style.display, 'block', 'shown while driving with a gun');
  g.press(7);
  g.frames(2);
  assert.ok(!g.RC.driveBy.active, 'a hold still waits out its tap moment');
  g.runTimers();
  g.frames(10);
  assert.ok(g.RC.driveBy.active, 'the hold leans out');
  assert.ok(b.classList.contains('held'), 'the button shows the aim is up');
  g.lift(7);
  g.frames(10);
  assert.ok(!g.RC.driveBy.active, 'the release lowers it');
  assert.ok(!b.classList.contains('held'));
});

test('a tap on the compact button switches the gun and never leans out', () => {
  const g = game({ touch: true });
  g.frames(2);
  g.press(7);
  g.lift(7);                                   /* before the hold moment */
  g.frames(2);
  assert.ok(!g.RC.driveBy.active, 'a tap never leans out');
  assert.strictEqual(g.RC.driveBy.weapon(), 'smg');
  assert.deepStrictEqual(g.flashes.slice(1), ['SMG'], 'the switch is named');
  g.press(7);
  g.lift(7);
  assert.strictEqual(g.RC.driveBy.weapon(), 'pistol', 'and back round');
});

test('another finger lifting never drops the hold or steals it', () => {
  const g = game({ touch: true });
  g.frames(2);
  g.press(7);
  g.runTimers();
  g.frames(2);
  assert.ok(g.RC.driveBy.active);
  g.lift(8);                                   /* the steering finger lets go */
  g.frames(2);
  assert.ok(g.RC.driveBy.active, 'the aim holds while another finger lifts');
  g.lift(7);
  g.frames(2);
  assert.ok(!g.RC.driveBy.active, 'only its own finger lowers it');
});

test('a finger the browser takes away does not drop the hold; its own does', () => {
  const g = game({ touch: true });
  g.frames(2);
  g.press(1);
  g.runTimers();
  g.frames(10);
  g.lift(2, 'pointercancel');
  g.frames(1);
  assert.ok(g.RC.driveBy.active, 'another finger');
  g.lift(1, 'pointercancel');
  g.frames(1);
  assert.ok(!g.RC.driveBy.active, 'its own');
});

test('a finger drag on the road view lays the aim while it is up', () => {
  const g = game({ touch: true });
  g.frames(2);
  g.press(7);
  g.runTimers();
  g.frames(4);
  const before = g.RC.driveBy.aim().clone();
  g.fire('pointerdown', { pointerType: 'touch', pointerId: 9, target: g.canvas, clientX: 100, clientY: 100 });
  g.fire('pointermove', { pointerType: 'touch', pointerId: 9, target: g.canvas, clientX: 160, clientY: 100 });
  const after = g.RC.driveBy.aim().clone();
  assert.ok(before.angleTo(after) > 0.1, 'the drag turns the aim');
  g.fire('pointerup', { pointerType: 'touch', pointerId: 9, target: g.canvas, clientX: 160, clientY: 100 });
  g.fire('pointermove', { pointerType: 'touch', pointerId: 9, target: g.canvas, clientX: 400, clientY: 100 });
  assert.ok(g.RC.driveBy.aim().angleTo(after) < 1e-9, 'a lifted finger stops laying the aim');
});

test('the hint is said on sitting in a car with a gun, not every frame', () => {
  const g = game({ touch: true });
  g.frames(2);
  assert.deepStrictEqual(g.flashes, ['Hold Aim to lean out, Fire to shoot, tap Aim to switch gun']);
  g.frames(5);
  assert.strictEqual(g.flashes.length, 1, 'quiet frames say nothing new');
  g.menu('pause');
  g.frames(1);
  g.menu('play');
  g.frames(2);
  assert.strictEqual(g.flashes.length, 2, 'a new sit asks again; the notice coordinator says it once');
});

test('on a desktop width no touch button is built and the hint names the mouse', () => {
  const g = game();
  g.frames(2);
  assert.strictEqual(g.button(), undefined, 'no touch button on a desktop width');
  assert.deepStrictEqual(g.flashes, ['Hold right mouse to aim from the car, left click to fire']);
});

test('a round kicks the gun and the hand up, then they settle; no round, no kick', () => {
  const g = game();
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  const gun = g.RC.driveBy.gun(), hand = g.RC.driveBy.hand().clone();
  const up = () => gun.getWorldDirection(new THREE.Vector3()).negate().y;
  const level = up();
  assert.strictEqual(g.RC.driveBy.recoil, 0);
  g.RC.driveBy.kick();
  assert.ok(up() > level + 0.2, 'up at once');
  assert.ok(g.RC.driveBy.hand().distanceTo(hand) > 0.04, 'the hand is thrown back with it');
  /* one very slow frame must still show it */
  g.RC.camera.update(0.5, {});
  assert.ok(g.RC.driveBy.recoil > 0.2);
  g.frames(20);
  assert.ok(g.RC.driveBy.recoil < 0.001 && Math.abs(up() - level) < 0.01);
  g.RC.driveBy.kick();
  g.fire('pointerup', { button: 2, buttons: 0 });
  g.frames(10);
  g.RC.driveBy.kick();
  assert.strictEqual(g.RC.driveBy.shot(), null);
});

test('a wall beside him brings the view in over the roof, looking the same way', () => {
  const g = game();
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  const open = g.camera.position.clone(), way = g.camera.quaternion.clone();
  g.wall(0.3);
  g.frames(1);
  const window = g.RC.driveBy.shot().window, at = g.camera.position;
  const flat = p => Math.hypot(p.x - window.x, p.z - window.z);
  assert.ok(flat(at) < 0.3 * flat(open), 'this side of the wall');
  assert.ok(at.y > window.y + 0.5, 'clear of the roof');
  assert.ok(g.camera.quaternion.angleTo(way) < 1e-6);
});

test('the view stays out at his window, and the hand stays while the view eases back', () => {
  const g = game();
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  const pose = g.RC.driveBy.pose();
  assert.ok(pose && pose.blend > 0.9, 'blended in');
  assert.ok(Math.abs(pose.turn) < 1e-9, 'the aim is along the nose at first');
  const window = new THREE.Vector3(-0.8, 1.2, 0), shoulder = new THREE.Vector3(-0.45, 1.01, 0);
  assert.ok(g.camera.position.x < shoulder.x - 0.05,
    'out at the window, not inside the cabin behind the head, got x=' + g.camera.position.x.toFixed(2));
  assert.ok(g.camera.position.distanceTo(window) < 1.0,
    'at the window opening, got ' + g.camera.position.distanceTo(window).toFixed(2));
  g.fire('pointerup', { button: 2, buttons: 0 });
  g.frames(2);
  assert.ok(g.RC.driveBy.blend > 0 && g.RC.driveBy.blend < 1, 'easing back');
  assert.ok(g.RC.driveBy.hand(), 'the hand is still out while easing back');
  assert.ok(g.RC.driveBy.pose(), 'the pose eases with it');
  g.frames(10);
  assert.strictEqual(g.RC.driveBy.hand(), null, 'the hand is back at the wheel');
  assert.strictEqual(g.RC.driveBy.pose(), null);
});

test('the pose turns after the aim off the nose, wrapped to one turn', () => {
  const g = game();
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  g.fire('pointermove', { button: -1, buttons: 2, movementX: 200 });
  g.frames(1);
  assert.ok(g.RC.driveBy.pose().turn < -0.05, 'turned after the aim');
  g.RC.car.state.heading = 1.2;
  g.frames(1);
  const turned = g.RC.driveBy.pose().turn;
  assert.ok(Math.abs(turned) <= Math.PI + 1e-9, 'wrapped to one turn, got ' + turned);
  g.fire('pointermove', { button: -1, buttons: 2, movementX: 100000 });
  g.frames(1);
  assert.ok(Math.abs(g.RC.driveBy.pose().turn) <= Math.PI + 1e-9, 'still one turn');
});

test('the driver window rolls down with the aim and shuts with it', () => {
  const g = game();
  const calls = [];
  g.RC.models.vehicleGlass = { roll: (mesh, side, open) => calls.push([side, +open.toFixed(3)]) };
  g.frames(2);
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  const down = calls[calls.length - 1];
  assert.strictEqual(down[0], -1, 'the driver side');
  assert.ok(down[1] > 0.9, 'rolled down with the aim, got ' + down[1]);
  const steady = calls.length;
  g.frames(10);
  assert.strictEqual(calls.length, steady, 'no roll calls once the window is down');
  g.fire('pointerup', { button: 2, buttons: 0 });
  g.frames(10);
  assert.strictEqual(calls[calls.length - 1][1], 0, 'shut again');
  const shut = calls.length;
  g.frames(10);
  assert.strictEqual(calls.length, shut, 'no roll calls once the window is shut');
});

/* a piece of the car's own frame in front of the window, x across from..to */
function pillar(g, from, to) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(to - from, 2, 0.1), new THREE.MeshBasicMaterial());
  m.position.set((from + to) / 2, 1.2, -0.6);
  g.RC.car.mesh.add(m);
}

function aiming() {
  const g = game();
  g.frames(2);
  g.fire('pointerdown', { button: 2, buttons: 2 });
  g.frames(10);
  return g;
}

test('the arm goes out past a pillar that is in the way', () => {
  const g = aiming();
  const before = g.RC.driveBy.shot().from.x;
  pillar(g, -0.86, -0.6);
  g.frames(30);
  const shot = g.RC.driveBy.shot();
  assert.ok(!shot.obstructed && shot.from.x < before - 0.1, 'moved out: ' + (before - shot.from.x));
});

test('with the whole frame in the way the arm is drawn in and no round can leave', () => {
  const g = aiming();
  pillar(g, -2, 0.5);
  g.frames(30);
  const shot = g.RC.driveBy.shot();
  assert.ok(shot.obstructed && shot.from.x > -0.85, 'drawn in: ' + shot.from.x);
  g.RC.car.mesh.clear();
  g.frames(30);
  assert.ok(!g.RC.driveBy.shot().obstructed, 'out again once clear');
});

test('the eye stays above a bank beside the car', () => {
  const g = aiming();
  g.bank(5);
  g.frames(2);
  assert.ok(g.camera.position.y >= 5.3, 'eye at ' + g.camera.position.y);
});

test('a window rolled down does not hold the arm in; one still up does', () => {
  const held = down => {
    const g = aiming();
    const m = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1, 0.02),
      new THREE.MeshBasicMaterial({ transparent: true }));
    m.position.set(-0.75, 1.2, -0.15);     /* across the arm, short of the hand */
    g.RC.car.mesh.add(m);
    g.RC.models.vehicleGlass = { roll() {}, opened: o => down && o === m };
    g.frames(30);
    return g.RC.driveBy.shot().obstructed;
  };
  assert.ok(!held(true));
  assert.ok(held(false));
});
