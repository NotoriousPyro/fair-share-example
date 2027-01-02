/* node --test real-car/test/ — the warhead case in the host's Spawn menu. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = file => fs.readFileSync(path.join(__dirname, '../js', file), 'utf8');

/* one seat with the real warhead.js, host-spawn.js and host-spawn-warhead.js */
function seat(id, seats) {
  const on = {}, sent = [];
  let carried = 0;
  const lan = {
    id, role: id === 1 ? 'host' : 'guest',
    get peers() { return Object.keys(seats).map(Number).filter(o => o !== id); },
    define() {}, on(type, fn) { (on[type] = on[type] || []).push(fn); },
    send(type, data, to) {
      sent.push([type, data, to]);
      const all = id === 1 ? (to ? [to] : lan.peers) : [1];
      all.forEach(o => seats[o] && seats[o].fire(type, JSON.parse(JSON.stringify(data)), id));
    }
  };
  const mesh = () => ({
    position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } },
    rotation: { y: 0 }, traverse() {}, parent: null
  });
  const window = {}, lines = [];
  const context = vm.createContext({ window, get RC() { return window.RC; }, document: {
    createElement: () => {
      const line = { style: {}, setAttribute() {} };
      lines.push(line);
      return line;
    },
    body: { appendChild() {}, classList: { contains: () => false } }
  } });
  const store = { warhead: 0 };
  const vault = { reach: 0.9, cradle: { x: 0, z: 0, hx: 0.8, hz: 1.5 },
    warhead: { visible: true }, rest: {}, action: null };
  const doors = new Set();
  window.RC = {
    save: { load: () => store, save() {} },
    lan, core: { scene: { add() {}, remove() {} } }, hud: { flash() {} },
    combatInput: {}, lanPopulation: { guest: () => id !== 1 },
    lanMotion: { player: () => ({ x: 1.5, y: 0, z: 0, h: 0 }) },
    player: { state: { pos: { x: 1.5, y: 0, z: 0 }, heading: 0, mode: 'foot', down: false },
      props: [], floor: () => 0, walk() {}, touch: () => false },
    car: { state: { pos: { x: 50, z: 50 } }, solidsNear: () => [] },
    police: { exceptional() {} }, models: { heavyWeapons: { make: mesh } },
    blast: { detonate() {} },
    weapons: { giveWarhead: () => { carried = 1; }, takeWarhead: () => { carried = 0; },
      ammoRoom: () => 10, addAmmo: () => 0 },
    ammoCaches: { model: mesh, KINDS: {} },
    armyBunker: { raiseAlarm() {}, vault, inside: () => false,
      setDoor: (n, open) => open ? doors.add(n) : doors.delete(n),
      openDoors: () => [...doors] },
    traffic: { vehicles: [], wrecks: [] },
    flight: { active: () => false }
  };
  loadScript.run(read('warhead.js'), context);
  loadScript.run(read('host-spawn.js'), context);
  loadScript.run(read('host-spawn-warhead.js'), context);
  loadScript.run(read('lan/bunker.js'), context);
  window.RC.lanBunker.init();
  window.RC.hostSpawn.init();
  const s = seats[id] = {
    warhead: window.RC.warhead, hostSpawn: window.RC.hostSpawn,
    player: window.RC.player, car: window.RC.car, lines,
    carried: () => carried, sent, store, vault,
    fire: (type, ...a) => (on[type] || []).forEach(fn => fn(...a)),
    spawn(key) { return window.RC.hostSpawn.spawn(key || 'warhead'); },
    items() { return window.RC.hostSpawn.items(); },
    /* stand where the case lies and take it through warhead.js's own prompt */
    takeCase() {
      const c = window.RC.warhead.cases[0];
      if (!c) return false;
      const offer = window.RC.warhead.reach({ x: c.at[0], y: c.at[1] - 0.2, z: c.at[2] });
      if (offer) offer.run();
      return !!offer;
    },
    wait(seconds) { for (let i = 0; i < seconds * 10; i++) window.RC.warhead.update(0.1); }
  };
  return s;
}

function game() {
  const seats = {};
  const host = seat(1, seats);
  const ann = seat(2, seats);
  seats[1].fire('join', 2);
  return { host, ann, seats,
    join() { const g = seat(3, seats); host.fire('join', 3); return g; } };
}

function solo() {
  const seats = {};
  return { host: seat(1, seats) };
}

test('Warhead is in the Spawn menu next to the weapons', () => {
  const g = game();
  const keys = g.host.items().map(i => i.key);
  assert.ok(keys.includes('warhead'), 'warhead in the picker');
  assert.ok(keys.includes('shotgun'), 'the others are still there');
  const w = g.host.items().find(i => i.key === 'warhead');
  assert.strictEqual(w.name, 'Warhead');
});

test('the button puts a fresh unarmed case at his feet, not in the host-spawn list', () => {
  const g = solo();
  const done = g.host.spawn();
  assert.ok(done.ok, done.reason);
  assert.strictEqual(g.host.warhead.cases.length, 1, 'a case in warhead.js');
  assert.strictEqual(g.host.hostSpawn.list().length, 0, 'not a host-spawn thing');
  const c = g.host.warhead.cases[0];
  /* 0.8 m ahead of him at (1.5, 0), heading 0 (north = -Z) */
  assert.ok(Math.abs(c.at[0] - 1.5) < 0.01 && Math.abs(c.at[2] - (-0.8)) < 0.01,
    'just ahead: ' + c.at);
  assert.strictEqual(g.host.carried(), 0, 'not auto-equipped');
  assert.strictEqual(g.host.warhead.bombs.length, 0, 'no countdown started');
  assert.strictEqual(g.host.warhead.state, 'vault', 'the cradle is untouched');
});

test('a nearby case shows its F prompt and hides it when he leaves', () => {
  const g = solo();
  g.host.spawn();
  const c = g.host.warhead.cases[0];
  Object.assign(g.host.player.state.pos, { x: c.at[0], y: c.at[1] - 0.2, z: c.at[2] });
  g.host.warhead.update(0.1);
  const line = g.host.lines.find(el => el.id === 'warhead-line');
  assert.ok(line, 'the warhead message line exists');
  assert.strictEqual(line.textContent, 'Press F to take the warhead');
  assert.notStrictEqual(line.style.display, 'none');
  g.host.player.state.pos.x += 10;
  g.host.warhead.update(0.1);
  assert.strictEqual(line.style.display, 'none');
});

test('each press lays a separate case; earlier ones stay', () => {
  const g = game();
  g.host.spawn();
  g.host.spawn();
  g.host.spawn();
  assert.strictEqual(g.host.warhead.cases.length, 3);
  const ids = g.host.warhead.cases.map(c => c.id);
  assert.strictEqual(new Set(ids).size, 3, 'distinct ids');
  for (let i = 0; i < 3; i++) for (let j = 0; j < i; j++) {
    const a = g.host.warhead.cases[i].at, b = g.host.warhead.cases[j].at;
    assert.ok(Math.hypot(a[0] - b[0], a[2] - b[2]) >= 0.65, 'cases do not overlap');
  }
});

test('a case is not put inside a wall', () => {
  const g = game();
  g.host.car.solidsNear = () => [{ x: 1.5, z: -0.8, cos: 1, sin: 0, hx: 3, hz: 0.2 }];
  const done = g.host.spawn(), c = g.host.warhead.cases[0];
  const inside = c && Math.abs(c.at[0] - 1.5) < 3 && Math.abs(c.at[2] + 0.8) < 0.2;
  assert.ok(!done.ok || !inside, 'the wall is not a placement: ' + (c && c.at));
  assert.strictEqual(g.host.warhead.cases.length, done.ok ? 1 : 0);
});

test('a case placed while driving is outside the car', () => {
  const g = game();
  g.host.player.state.mode = 'driving';
  Object.assign(g.host.car.state.pos, { x: 1.5, z: 0 });
  g.host.car.state.heading = 0;
  const done = g.host.spawn();
  assert.ok(done.ok, done.reason);
  const c = g.host.warhead.cases[0];
  const dx = c.at[0] - 1.5, dz = c.at[2];
  assert.ok(!(Math.abs(dx) < 1.15 && Math.abs(dz) < 2.45), 'outside the car footprint: ' + c.at);
});

test('the phone limit still applies to warhead cases', () => {
  const g = game();
  for (let i = 0; i < 20; i++) assert.ok(g.host.spawn().ok, 'case ' + (i + 1));
  const done = g.host.spawn();
  assert.strictEqual(done.ok, false);
  assert.match(done.reason, /Too much/);
  assert.strictEqual(g.host.warhead.cases.length, 20);
});

test('a guest takes his own case once; the host sees it gone', () => {
  const g = game();
  g.host.spawn();
  assert.strictEqual(g.ann.warhead.cases.length, 1, 'the guest sees the case');
  assert.ok(g.ann.takeCase(), 'the guest takes it');
  assert.strictEqual(g.ann.carried(), 1);
  assert.strictEqual(g.host.warhead.cases.length, 0, 'gone for the host too');
  assert.strictEqual(g.ann.warhead.cases.length, 0, 'gone for the guest');
  assert.strictEqual(g.host.carried(), 0, 'the host did not get it');
  /* a second case goes to the host, not to the guest twice */
  g.host.spawn();
  assert.ok(g.host.takeCase(), 'the host takes the next one');
  assert.strictEqual(g.host.carried(), 1);
  assert.strictEqual(g.ann.carried(), 1, 'the guest still has only his own');
});

test('a late joiner hears of the cases still lying there', () => {
  const g = game();
  g.host.spawn();
  g.host.spawn();
  const bo = g.join();
  assert.strictEqual(bo.warhead.cases.length, 2, 'both cases mirrored to the late joiner');
});

test('a case placed while a planted one ticks does not disturb it', () => {
  const g = game();
  /* the host takes from the cradle and arms it */
  g.host.warhead.update(0.1);
  const offer = g.host.vault.action && g.host.vault.action(g.host.warhead ? { x: 0, z: 0 } : null);
  assert.ok(offer, 'cradle offer');
  offer.run();
  assert.strictEqual(g.host.carried(), 1);
  g.host.warhead.use();
  g.host.wait(1);
  g.host.warhead.use();
  assert.strictEqual(g.host.warhead.bombs.length, 1, 'one ticking');
  const leftBefore = g.host.warhead.bombs[0].left;
  /* now spawn a fresh case from the menu */
  const done = g.host.spawn();
  assert.ok(done.ok, done.reason);
  assert.strictEqual(g.host.warhead.cases.length, 1, 'the new case');
  assert.strictEqual(g.host.warhead.bombs.length, 1, 'the bomb still ticking');
  assert.ok(g.host.warhead.bombs[0].left <= leftBefore, 'its clock ran on');
  g.host.wait(1);
  assert.ok(g.host.warhead.bombs[0].left < leftBefore, 'still counting down');
});

test('a guest cannot spawn from the menu', () => {
  const g = game();
  const done = g.ann.spawn();
  assert.strictEqual(done.ok, false);
  assert.match(done.reason, /host/);
  assert.strictEqual(g.ann.warhead.cases.length, 0);
});

test('the cradle restock is not reset by menu spawns', () => {
  const g = game();
  /* take the cradle's warhead: restock starts at 300 s */
  g.host.warhead.update(0.1);
  const offer = g.host.vault.action && g.host.vault.action({ x: 0, z: 0 });
  offer.run();
  assert.strictEqual(g.host.warhead.state, 'carried');
  g.host.wait(10);
  const done = g.host.spawn();
  assert.ok(done.ok);
  /* the cradle is still empty and the restock clock still runs */
  assert.strictEqual(g.host.vault.warhead.visible, false, 'cradle still empty');
  g.host.wait(295);
  assert.strictEqual(g.host.vault.warhead.visible, true, 'restocked on its own schedule');
});
