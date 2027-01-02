'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = file => fs.readFileSync(path.join(__dirname, '../js', file), 'utf8');

/* a host and two guests, each with the real warhead and the real wiring */
function game() {
  const seats = {}, blasts = [], stars = [];
  function seat(id) {
    const on = {}, doors = new Set(), prop = { visible: true };
    let carried = 0;
    const lan = {
      id, role: id === 1 ? 'host' : 'guest',
      get peers() { return Object.keys(seats).map(Number).filter(o => o !== id); },
      define() {}, on(type, fn) { (on[type] = on[type] || []).push(fn); },
      send(type, data, to) {
        const all = id === 1 ? (to ? [to] : lan.peers) : [1];
        all.forEach(o => seats[o].fire(type, JSON.parse(JSON.stringify(data)), id));
      }
    };
    const vault = { reach: 0.9, cradle: { x: 0, z: 0, hx: 0.8, hz: 1.5 }, warhead: prop, rest: {}, action: null };
    const mesh = () => ({ position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } },
      rotation: {}, traverse() {} });
    const window = {};
    const context = vm.createContext({ window, get RC() { return window.RC; }, document: {
      createElement: () => ({ style: {}, setAttribute() {} }), body: { appendChild() {}, classList: { contains: () => false } } } });
    const store = { warhead: 0 };
    window.RC = {
      save: { load: () => store, save() {} },
      lan, core: { scene: { add() {}, remove() {} } }, hud: { flash() {} }, combatInput: {},
      lanPopulation: { guest: () => id !== 1 }, lanMotion: { player: () => ({ x: 1.5, y: 0, z: 0, h: 0 }) },
      player: { state: { pos: { x: 1.5, y: 0, z: 0 }, heading: 0 }, touch: () => false },
      police: { exceptional: (event, at, who) => stars.push([id, who || 1]) }, models: { heavyWeapons: { make: mesh } },
      blast: { detonate: (at, opts) => blasts.push([id, opts.remote || opts.owner]) },
      weapons: { giveWarhead: () => { carried = 1; }, takeWarhead: () => { carried = 0; } },
      armyBunker: { raiseAlarm() {}, vault, setDoor: (n, open) => open ? doors.add(n) : doors.delete(n),
        openDoors: () => [...doors] }
    };
    loadScript.run(read('warhead.js'), context);
    loadScript.run(read('lan/bunker.js'), context);
    window.RC.lanBunker.init();
    const s = seats[id] = {
      doors, prop, store, warhead: window.RC.warhead,
      carried: () => carried,
      fire: (type, ...a) => (on[type] || []).forEach(fn => fn(...a)),
      open(name) { doors.add(name); window.RC.armyBunker.onDoor(name, true); },
      take() {
        window.RC.warhead.update(0.1);
        const offer = vault.action && vault.action(window.RC.player.state.pos);
        if (offer) offer.run();
        return !!offer;
      },
      wait(seconds) { for (let i = 0; i < seconds * 10; i++) window.RC.warhead.update(0.1); }
    };
    return s;
  }
  const host = seat(1), ann = seat(2);
  seats[1].fire('join', 2);
  return { host, ann, blasts, stars, join() { const g = seat(3); host.fire('join', 3); return g; },
    leave(id) { delete seats[id]; host.fire('leave', id); } };
}

test('a door a friend opens is open for the host and the others, late ones too', () => {
  const g = game();
  g.ann.open('vault');
  assert.ok(g.host.doors.has('vault'), 'or the host stops him in an open doorway');
  assert.ok(g.join().doors.has('vault'));
});

test('a friend takes the one warhead and the host sets it off for him', () => {
  const g = game(), bo = g.join();
  assert.ok(g.ann.take());
  assert.deepStrictEqual([g.ann.warhead.state, g.ann.carried(), g.host.warhead.state, bo.warhead.state],
    ['carried', 1, 'lent', 'lent']);
  assert.ok(!g.host.take() && !bo.take(), 'nobody takes a second one');
  assert.ok(!g.host.prop.visible && !bo.prop.visible);
  g.host.warhead.recover();
  assert.strictEqual(g.host.warhead.state, 'lent', 'the host being arrested does not take it from him');
  g.ann.wait(0.1);
  g.ann.warhead.use();
  g.ann.wait(1);
  g.ann.warhead.use();
  assert.deepStrictEqual([g.host.warhead.state, bo.warhead.state, g.ann.carried()], ['armed', 'armed', 0]);
  [g.ann, bo, g.host].forEach(s => s.wait(31));
  assert.deepStrictEqual(g.blasts, [[1, 2]]);
});

test('it goes back to the vault when who has it is caught or leaves', () => {
  const g = game();
  g.ann.take();
  g.ann.warhead.recover();
  assert.deepStrictEqual([g.host.warhead.state, g.host.prop.visible], ['vault', true]);
  g.ann.take();
  g.leave(2);
  assert.deepStrictEqual([g.host.warhead.state, g.host.prop.visible], ['vault', true]);
});

test('the stars for a friend\'s theft are that friend\'s', () => {
  const g = game();
  g.ann.take();
  assert.deepStrictEqual(g.stars.filter(s => s[0] === 1), [[1, 2]]);
});

test('a new round on either side leaves one warhead, and an ended game takes the friend\'s along', () => {
  const g = game();
  g.ann.take();
  g.host.store.warhead = 0;   /* a save with nothing to wait for */
  g.host.warhead.reset();
  assert.deepStrictEqual([g.ann.warhead.state, g.ann.carried()], ['vault', 0]);
  g.host.take();
  g.ann.warhead.reset();
  assert.strictEqual(g.ann.warhead.state, 'lent', 'the host still has it');
  g.host.store.warhead = 0;
  g.host.warhead.reset();
  g.ann.take();
  g.host.fire('end');
  assert.deepStrictEqual([g.host.warhead.state, g.host.prop.visible], ['vault', true]);
});

test('five minutes after it was taken another lies there, and both count down by themselves', () => {
  const g = game(), plant = s => { s.warhead.use(); s.wait(1); s.warhead.use(); };
  g.ann.take();
  g.host.wait(299);
  assert.ok(!g.host.take(), 'not yet');
  g.host.wait(2);
  g.host.wait(400);
  assert.ok(g.host.take(), 'and one is there');
  assert.ok(!g.host.take(), 'never two');
  plant(g.ann);
  g.host.wait(10);
  plant(g.host);
  assert.strictEqual(g.host.warhead.bombs.length, 2);
  [g.ann, g.host].forEach(s => s.wait(19));
  assert.deepStrictEqual(g.blasts, [[1, 2]], 'hers first');
  [g.ann, g.host].forEach(s => s.wait(30));
  assert.deepStrictEqual(g.blasts, [[1, 2], [1, 'player']], 'then his, each once');
});

test('the wait is kept in the save, and a loaded game takes it up', () => {
  const g = game();
  g.host.take();
  g.host.warhead.use();
  g.host.wait(1);
  g.host.warhead.use();          /* armed, and gone off: used up */
  g.host.wait(99);
  assert.ok(g.host.store.warhead > 180 && g.host.store.warhead <= 210, '' + g.host.store.warhead);
  g.host.warhead.reset();
  assert.deepStrictEqual([g.host.warhead.state, g.host.prop.visible], ['spent', false]);
  g.host.wait(g.host.store.warhead + 1);
  assert.deepStrictEqual([g.host.warhead.state, g.host.store.warhead], ['vault', 0]);
});

test('a case put down on the ground goes to one taker and leaves the cradle alone', () => {
  const g = game(), bo = g.join(), at = { x: 1.5, y: 0, z: 0 };
  assert.strictEqual(g.ann.warhead.spawn(at, 0), false, 'only the host puts one down');
  g.host.warhead.spawn(at, 0);
  const offer = g.ann.warhead.reach({ x: 1.5, y: 0, z: -0.8 }), late = bo.warhead.reach({ x: 1.5, y: 0, z: -0.8 });
  offer.run();
  late.run();
  assert.deepStrictEqual([g.ann.carried(), bo.carried(), g.host.warhead.cases.length, bo.warhead.cases.length], [1, 0, 0, 0]);
  assert.deepStrictEqual([g.host.prop.visible, g.blasts.length, g.stars.length], [true, 0, 0]);
});

test('a restart gives back one not used up yet, his own or a friend\'s', () => {
  for (const who of ['host', 'ann']) {
    const g = game();
    g[who].take();
    g.host.warhead.reset();
    assert.deepStrictEqual([g.host.warhead.state, g.host.prop.visible, g.host.store.warhead, g[who].carried()],
      ['vault', true, 0, 0], who);
  }
});
