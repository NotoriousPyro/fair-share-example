'use strict';
/* A city gives every player his own arrival: the spot the session sent him,
 * and a start slot for his car that no other seat's car stands in. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const root = path.join(__dirname, '..');
const source = name => fs.readFileSync(path.join(root, name), 'utf8');

/* the world module with everything it touches stubbed; returns the arrive
 * callback it hands to motion.js, and switches the app state on demand */
function world() {
  const window = { RC: {} };
  const context = vm.createContext(Object.assign(window, { window, THREE, performance, console }));
  const RC = window.RC;
  const noop = () => {};
  const mod = () => ({ init: noop, update: noop });
  let state = 'menu', arrive = null, rounds = 0;
  const placed = [], parked = [];
  RC.app = { getState: () => state,
    startRound: () => { rounds++; RC.player.state.mode = 'driving'; RC.lanWorld.roundStarted(); } };
  RC.lan = { id: 2, role: 'guest', peers: [], define: noop, on: noop };
  RC.player = { state: { mode: 'driving' }, exit: noop,
    place: (d, h) => placed.push({ d, h }) };
  RC.car = { state: { speed: 0 } };
  for (const name of ['lanLobby', 'lanPopulation', 'lanArrest', 'lanState', 'lanFoot',
    'lanCombat', 'lanBikes', 'lanAircraft', 'lanBunker', 'lanFalls', 'ammoCaches']) {
    RC[name] = mod();
  }
  RC.lanNames = { init: noop, on: noop };
  RC.lanMotion = { init: (moved, a) => { arrive = a; }, update: noop };
  RC.lanVehicles = Object.assign(mod(), { park: () => parked.push(1), sitting: () => null });
  loadScript.run(source('js/lan/world.js'), context);
  RC.lanWorld.init();
  return { RC, arrive: d => arrive(d), placed, parked, rounds: () => rounds,
    state: s => { state = s; }, update: dt => RC.lanWorld.update(dt) };
}

test('a round started in a city parks a seat after the first in his slot', () => {
  const w = world();
  w.RC.app.startRound();
  assert.strictEqual(w.rounds(), 1, 'the round itself runs');
  assert.strictEqual(w.parked.length, 1, 'the car is parked out of the shared pose');
  /* the first seat keeps the start line, and no session changes nothing */
  const first = world();
  first.RC.lan.id = 1;
  first.RC.app.startRound();
  assert.strictEqual(first.parked.length, 0);
  const alone = world();
  alone.RC.lan.id = null;
  alone.RC.app.startRound();
  assert.strictEqual(alone.parked.length, 0);
});

test('an arrival heard before the round starts waits for the round', () => {
  const w = world();
  const spot = { x: -495.2, z: -148.6, h: 0 };
  w.arrive(spot);                       /* heard in the menu */
  assert.strictEqual(w.placed.length, 0, 'not applied over the menu');
  w.RC.app.startRound();                /* the arrival parks the car itself */
  assert.strictEqual(w.parked.length, 0, 'the round start leaves the car alone');
  w.state('play');
  w.update(0.016);
  assert.strictEqual(w.parked.length, 1, 'the car is parked out of the way');
  assert.deepStrictEqual(w.placed, [{ d: spot, h: 0 }], 'he stands where the session put him');
  w.update(0.016);                      /* once applied it is not applied again */
  assert.strictEqual(w.placed.length, 1);
});

test('an arrival heard in play applies at once, as before', () => {
  const w = world();
  w.state('play');
  const spot = { x: -495.2, z: -148.6, h: 0 };
  w.arrive(spot);
  assert.strictEqual(w.parked.length, 1);
  assert.deepStrictEqual(w.placed, [{ d: spot, h: 0 }]);
});

test('a round start and an arrival never park the car twice', () => {
  const w = world();
  w.RC.app.startRound();                /* no arrival on the way: parked */
  assert.strictEqual(w.parked.length, 1);
  w.state('play');
  w.arrive({ x: -495.2, z: -148.6, h: 0 });   /* one heard a frame later */
  assert.strictEqual(w.parked.length, 1, 'not parked a second time');
  assert.strictEqual(w.placed.length, 1, 'but he still stands where he was sent');
});

test('every later round parks the car again: its start put it on the shared pose', () => {
  const w = world();
  w.state('play');
  w.RC.app.startRound();
  w.RC.app.startRound();
  assert.strictEqual(w.parked.length, 2);
});

test('the round start of the app itself tells the session', () => {
  /* the menu's New game and Continue call it from inside app.js */
  const body = source('js/app.js').split('function startRound()')[1].split('\n  function ')[0];
  assert.match(body, /RC\.player\.init\(\);\s*if \([^)]*\) RC\.lanWorld\.roundStarted\(\);/);
});
