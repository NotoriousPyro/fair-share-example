'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

/* One machine: the real lan/state.js over a town of two houses that only
   writes down what is done to it. */
function machine(role, id, wire) {
  const types = {}, on = {};
  const done = [];
  const house = (name, x) => {
    const h = Object.assign(new THREE.Group(), { name });
    h.position.x = x;
    h.userData.size = { x: 8, z: 8 };
    h.updateMatrixWorld();
    return h;
  };
  const houses = [house('home', 20), house('home', 10)];
  const game = { done, houses, role, held: false, time: 0, taken: [0, 0], guns: [0, 0, 0] };
  game.window = game;
  game.addEventListener = (t, fn) => { game.on = game.on || {}; game.on[t] = fn; };
  game.THREE = THREE;
  game.performance = performance;
  game.RC = {
    core: { scene: { updateMatrixWorld() {}, traverse: (fn) => houses.forEach(fn) } },
    warheadWave: { start: () => {}, reset: () => {} },
    buildingRestoration: { restore: () => { done.push('restore'); return true; } },
    vehicleRoll: { topple: () => true, moving: () => game.rolling,
      base: () => ({ x: 12, z: 34, h: 1.5, side: -1 }) },
    car: { blast: () => { game.sliding = true; }, sliding: () => !!game.sliding, state: { pos: { x: 0, y: 0, z: 0 } }, groundHeight: () => 0 },
    player: { props: [], lay: (...pose) => done.push('lay ' + pose.join(' ')), standBack: () => done.push('stood'),
      burn: (x, z) => done.push('burn ' + x + ' ' + z) },
    lan: {
      role, id, peers: [],
      define: (t, spec) => { types[t] = spec; },
      on: (t, fn) => { (on[t] = on[t] || []).push(fn); },
      send: (t, d, to) => wire.push({ from: game, to, t, d: JSON.stringify(d) })
    },
    buildingDamage: {
      covers: (o) => houses.includes(o),    /* a body of several walls is not one */
      bodyOf: (o) => o.body || o,
      clear: () => { done.length = 0; game.RC.vehicleBreach.clear(); },   /* as the real one does */
      blast: (p, r, j, sees, among) => {
        game.sees = sees;
        game.among = among;
        done.push('blast ' + p.x + ' ' + r);
        if (game.role === 'host' && sees) sees(houses[1]);     /* what it reaches */
      },
      hit: (o, c, speed) => done.push('hit ' + o.name + ' ' + houses.indexOf(o) + ' ' + speed),
      porch: () => done.push('porch'),
      post: (h, i) => { done.push('post ' + i); return 5; },
      column: (h, i, j) => { done.push('column ' + i + ' ' + j); game.changes = (game.changes || 0) + 1; return 0; },
      shrug: 100,
      version: () => game.changes || 0,
      rotor: () => done.push('rotor')
    },
    vehicleBreach: (() => {
      const holes = new Set();
      return { clear: () => holes.clear(), open: (shell, d) => {
        const key = houses.indexOf(shell) + ' ' + d.join();
        if (holes.has(key)) return false;
        holes.add(key);
        done.push('hole ' + houses.indexOf(shell) + ' ' + d[1] + ' ' + d[2]);
        return true;
      } };
    })(),
    save: { hold: () => { game.held = true; }, release: () => { game.held = false; }, held: () => game.held },
    daycycle: { time: () => game.time, setTime: (t) => { game.time = t; } },
    armyBunker: { site: { name: 'bunker' }, mend: () => { game.mends = (game.mends || 0) + 1; },
      /* the host leaves a roof open; another screen is told which */
      blast: (p, r, j, open) => { done.push('bunker ' + p.x + ' ' + r); game.open = open; return [role === 'host' ? 3 : 4]; },
      carHit: (at, normal, joules) => done.push('carHit ' + at.x + ' ' + joules) },
    extraWeapons: { spots: () => game.guns, takeSpots: (l) => l.forEach((v, i) => { if (v) game.guns[i] = v; }) },
    weapons: { spots: () => game.taken, takeSpots: (l) => l.forEach((v, i) => { if (v) game.taken[i] = v; }) }
  };
  vm.createContext(game);
  for (const file of ['world/building-registry.js', 'lan/collapse-state.js', 'lan/state.js']) {
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), game);
  }
  game.RC.lanState.init();
  game.emit = (t, a, b) => (on[t] || []).forEach((fn) => fn(a, b));
  game.take = (t, d, from) => {
    const clean = types[t].valid(JSON.parse(d));
    assert.ok(clean !== null, 'refused ' + t + ' ' + d);
    game.emit(t, clean, from);
  };
  return game;
}

function pair() {
  const wire = [];
  const host = machine('host', 1, wire), guest = machine('guest', 2, wire);
  const run = (seconds = 1) => {
    for (let t = 0; t < seconds; t += 0.05) {
      host.RC.lanState.update(0.05);
      guest.RC.lanState.update(0.05);
      while (wire.length) {
        const m = wire.shift();
        if (m.from === host) guest.take(m.t, m.d, 1); else host.take(m.t, m.d, 2);
      }
    }
  };
  const join = () => { host.RC.lan.peers = [2]; guest.emit('welcome'); host.emit('join', 2); };
  return { wire, host, guest, run, join };
}

const wall = { x: 1, z: 2, nx: 0, nz: 1 };

test('a friend who joins after the damage gets all of it, in order', () => {
  const { host, guest, run, join } = pair();
  const d = host.RC.buildingDamage;
  d.blast({ x: 7, y: 1, z: 0 }, 9, 320000);
  for (let i = 0; i < 12; i++) d.hit(host.houses[0], wall, 10 + i);
  d.post(host.houses[1], 1, 500, wall);
  d.hit(host.houses[0], wall, 1);                      /* a scrape is not news */
  guest.RC.buildingDamage.clear();
  join();
  run();
  assert.deepStrictEqual(guest.done, host.done.slice(0, -1));
  d.blast({ x: 8, y: 1, z: 0 }, 7, 100);
  run();
  assert.strictEqual(guest.done.at(-1), 'blast 8 7');
});

test('a friend\'s own blow happens once, where the host has it', () => {
  const { host, guest, run, join } = pair();
  join();
  run();
  guest.RC.buildingDamage.hit(guest.houses[1], wall, 15);
  assert.deepStrictEqual(guest.done, [], 'not before the host has it');
  run();
  assert.deepStrictEqual(host.done, ['hit home 1 15']);
  assert.deepStrictEqual(guest.done, host.done);
});

test('a column worn by a friend\'s car is worn for both, and for who comes late', () => {
  const { host, guest, run, join } = pair();
  join();
  run();
  guest.RC.buildingDamage.column(guest.houses[0], 150, 500);
  guest.RC.buildingDamage.column(guest.houses[0], 150, 50);     /* shrugged off */
  run();
  assert.deepStrictEqual(host.done, ['column 150 500']);
  assert.deepStrictEqual(guest.done, host.done);
  guest.RC.buildingDamage.clear();
  run();
  assert.deepStrictEqual(guest.done, host.done, 'after the friend started over');
});

test('starting over and a lost message both end with the same town', () => {
  const { wire, host, guest, run, join } = pair();
  join();
  for (let i = 0; i < 6; i++) host.RC.buildingDamage.hit(host.houses[0], wall, 10 + i);
  host.RC.lanState.update(0.05);
  wire.splice(wire.findIndex((m) => m.t === 'op') + 1, 1);
  run();
  assert.deepStrictEqual(guest.done, host.done, 'after one was lost');
  guest.RC.buildingDamage.clear();
  run();
  assert.deepStrictEqual(guest.done, host.done, 'after the friend started over');
  host.RC.buildingDamage.clear();
  host.RC.buildingDamage.porch(host.houses[0], wall, 9);
  run();
  assert.deepStrictEqual(guest.done, ['porch'], 'after the host started over');
});

test('time and taken weapons are shared; leaving gives back his own game', () => {
  const { host, guest, run, join } = pair();
  join();
  assert.strictEqual(guest.held, true, 'nothing is saved as a guest');
  host.time = 123;
  guest.taken = [0, 60];
  run(3);
  assert.strictEqual(guest.time, 123);
  assert.deepStrictEqual(host.taken, [0, 60]);
  host.RC.buildingDamage.porch(host.houses[0], wall, 9);
  run();
  guest.emit('end');
  assert.strictEqual(guest.held, false);
  assert.deepStrictEqual(guest.done, []);
});

test('a setting a guest changes stays his after he leaves, the money does not', () => {
  const store = {};
  const RC = {};
  const window = { RC, localStorage: { getItem: k => k in store ? store[k] : null, setItem: (k, v) => { store[k] = v; } } };
  require('node:vm').runInNewContext(require('node:fs').readFileSync(__dirname + '/../js/save.js', 'utf8'), { window, RC });
  const save = window.RC.save;
  save.load().wallet = 300;
  save.hold();
  save.load().cameraMode = 'cockpit';
  save.load().wallet = 900;
  save.save();
  save.release();
  assert.strictEqual(save.load().cameraMode, 'cockpit');
  assert.strictEqual(save.load().wallet, 300);
});

test('when the host starts over, the friend gets a whole town at once', () => {
  const { host, guest, run, join } = pair();
  guest.RC.buildingDamage.clear();
  join();
  host.RC.buildingDamage.blast({ x: 7, y: 1, z: 0 }, 9, 320000);
  run();
  assert.strictEqual(guest.done.length, 1);
  host.RC.buildingDamage.clear();
  run();
  assert.deepStrictEqual(guest.done, []);
  host.RC.buildingDamage.blast({ x: 8, y: 1, z: 0 }, 7, 100);
  run();
  assert.deepStrictEqual(guest.done, host.done);
});

test('a long gun one of them takes is gone for the other', () => {
  const { host, guest, run, join } = pair();
  join();
  host.guns[1] = 40;
  run();
  assert.deepStrictEqual(guest.guns, [0, 40, 0]);
  guest.guns[2] = 12.5;
  run();
  assert.strictEqual(host.guns[2], 13);
});

const hole = [1, -1.5, 1.5, 5, 1, 2, 0, 1, 0, -12];

test('a hole a car breaks is there for a friend already in and one who comes late', () => {
  const { host, guest, run, join } = pair();
  host.RC.vehicleBreach.open(host.houses[0], hole);
  join();
  run();
  host.RC.vehicleBreach.open(host.houses[1], hole);
  run();
  assert.deepStrictEqual(guest.done, ['hole 0 -1.5 1.5', 'hole 1 -1.5 1.5']);
});

test('a friend drives through at once, and the host gets the same hole once', () => {
  const { host, guest, run, join } = pair();
  join();
  run();
  guest.RC.vehicleBreach.open(guest.houses[1], hole);
  assert.deepStrictEqual(guest.done, ['hole 1 -1.5 1.5'], 'he is not stopped by it meanwhile');
  run();
  assert.deepStrictEqual(host.done, guest.done);
  assert.strictEqual(guest.done.length, 1);
});

test('a friend sees the warhead the host set off, also one who comes late, and harms nothing', () => {
  const wire = [], seen = [];
  let now = 1000;
  const host = machine('host', 1, wire), guest = machine('guest', 2, wire);
  for (const game of [host, guest]) {
    game.performance = { now: () => now };
    game.RC.lan.peers = game === host ? [2] : [];
  }
  guest.RC.blast = { witness: (at, age) => seen.push([at.x, at.z, age]) };
  host.RC.warheadWave.start({ x: 5, y: 1, z: 7 });
  now += 40000;
  host.emit('join', 2);
  host.RC.lanState.update(0.05);
  wire.filter((m) => m.from === host && (m.t === 'op' || m.t === 'fresh'))
    .forEach((m) => guest.take(m.t, m.d, 1));
  assert.deepStrictEqual(seen, [[5, 7, 40]]);
  assert.deepStrictEqual(guest.done, []);
});

test('a parked car the host tips lies the same for a friend, once it has come to rest', () => {
  const { host, guest, run, join } = pair();
  join();
  run();
  guest.done.length = 0;
  const mesh = {};
  host.RC.player.props.push({ kind: 'parked', mesh, entry: { x: 10, z: 30 } });
  host.rolling = true;
  host.RC.vehicleRoll.topple(mesh, -1);
  run();
  assert.deepStrictEqual(guest.done, [], 'still falling');
  host.rolling = false;
  run();
  assert.deepStrictEqual(guest.done, ['lay 10 30 12 34 1.5 -1']);
});

test('a parked car the host\'s blast only pushes is where the host has it for a friend', () => {
  const { host, guest, run, join } = pair();
  join();
  run();
  guest.done.length = 0;
  const mesh = { position: { x: 10, z: 30 }, rotation: { y: 0.5 } };
  host.RC.vehicleRoll.base = () => null;
  host.RC.player.props.push({ kind: 'parked', mesh, entry: { x: 10, z: 30 } });
  host.RC.car.blast();
  run();
  assert.deepStrictEqual(guest.done, [], 'still sliding');
  mesh.position.x = 14;
  host.sliding = false;
  run();
  assert.deepStrictEqual(guest.done, ['lay 10 30 14 30 0.5 0']);
});

test('a friend sees the buildings that burn in the host\'s town, and no longer', () => {
  const { host, guest, run, join } = pair();
  let burning = [[10, 20, 6]];
  host.RC.emergency = { fires: () => burning };
  const lit = new Set();
  guest.RC.fire = { ignite: (x, z) => lit.add(x + ' ' + z), extinguish: (x, z) => lit.delete(x + ' ' + z) };
  join();
  run();
  assert.deepStrictEqual([...lit], ['10 20']);
  burning = [[10, 20, 6], [30, 40, 5]];
  run();
  assert.deepStrictEqual([...lit], ['10 20', '30 40']);
  burning = [[30, 40, 5]];
  run();
  assert.deepStrictEqual([...lit], ['30 40']);
  guest.RC.buildingDamage.clear();   /* he starts over: still burning there */
  lit.clear();                       /* as his own new round does */
  run();
  assert.deepStrictEqual([...lit], ['30 40']);
  guest.emit('end');
  assert.deepStrictEqual([...lit], []);
});

test('a parked car that burns out in the host\'s town is burnt for a friend too', () => {
  const { host, guest, run, join } = pair();
  const world = { name: 'world' };
  host.RC.data = { parkedCars: [{ x: 10, z: 30 }] };
  const standing = { position: { x: 10, z: 30 }, parent: world };
  const thrown = { position: { x: 70, z: 80 }, parent: {} };
  host.RC.player.props.push({ kind: 'parked', mesh: thrown, entry: { x: 50, z: 60 } });
  [standing, thrown, { position: { x: 0, z: 0 }, parent: world }].forEach((mesh) =>
    host.on['rc:vehicle-destroyed']({ detail: { mesh } }));
  join();
  run();
  assert.deepStrictEqual(guest.done.filter((d) => d !== 'stood'), ['burn 10 30', 'burn 50 60']);
});

test('a mended house is not broken and mended again for one who comes later', () => {
  const { host, guest, run, join } = pair();
  for (const g of [host, guest]) loadScript.run(fs.readFileSync(__dirname + '/../js/lan/structural-hits.js', 'utf8'), g);
  const [a, b] = host.houses.map((h) => host.RC.buildingRegistry.idOf(h));
  const log = [['hit', [a, 1, 2, 0, 1, 9, 0]], ['blast', [0, 0, 0, 5, 9], [a, b]], ['blast', [0, 0, 0, 5, 9], [a]],
    ['hit', [b, 1, 2, 0, 1, 9, 0]]];
  host.RC.lanStructural.forget(log, a, host.houses[0]);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(log)),
    [['skip', []], ['blast', [0, 0, 0, 5, 9], [b]], ['skip', []], ['hit', [b, 1, 2, 0, 1, 9, 0]]]);
  guest.take('op', JSON.stringify([1, 0, 'skip', []]), 1);
  assert.deepStrictEqual(guest.done, []);
});

test('a mended building of several walls is forgotten whichever wall was hit', () => {
  const { host, guest, run, join } = pair();
  for (const g of [host, guest]) loadScript.run(fs.readFileSync(__dirname + '/../js/lan/structural-hits.js', 'utf8'), g);
  const body = new THREE.Group();
  body.userData.size = { x: 1, z: 1 };
  host.houses.concat(guest.houses).forEach((h) => { h.body = body; });   /* two walls of it */
  host.RC.buildingDamage.hit(host.houses[1], wall, 12);
  host.RC.buildingRestoration.restore(body);
  guest.done.length = 0;
  join();
  run();
  assert.deepStrictEqual(guest.done.filter((d) => d !== 'stood'), ['restore'], 'no damage to show first');
});

test('a friend who joins has the weather of the host at once', () => {
  const { wire, host, guest, join } = pair();
  host.time = 1234.5;
  join();
  wire.splice(0).filter((m) => m.t === 'clock').forEach((m) => guest.take(m.t, m.d, 1));
  assert.strictEqual(guest.time, 1234.5);
});

test('a guest jet\'s own burst spares the building it flew into, on the host too', () => {
  const { host, guest, run } = pair();
  run(0.2);
  host.RC.blast = { clear: () => true };
  const sees = () => true;
  sees.spared = guest.houses[0];
  guest.RC.buildingDamage.blast({ x: 1, y: 2, z: 3 }, 7, 100, sees);
  run(0.2);
  assert.deepStrictEqual(host.houses.map(h => host.sees(h, h)), [false, true]);
});

test('a burst goes to a guest with the buildings the host reached, and no others', () => {
  const { host, guest, run, join } = pair();
  join();
  run();
  host.RC.buildingDamage.blast({ x: 7, y: 1, z: 0 }, 9, 320000, undefined, undefined);
  run();
  assert.deepStrictEqual([...guest.among], [guest.houses[1]]);
});

test('a blow on the bunker, whoever set it off, is the same for everybody', () => {
  const { host, guest, run, join } = pair();
  host.RC.armyBunker.blast({ x: 3, y: 1, z: 0 }, 13, 650000);
  join();
  run();
  guest.RC.armyBunker.blast({ x: 4, y: 1, z: 0 }, 7, 140000);
  run();
  const blows = done => done.filter(d => d.startsWith('bunker'));
  assert.deepStrictEqual(blows(host.done), ['bunker 3 13', 'bunker 4 7']);
  assert.deepStrictEqual(blows(guest.done), blows(host.done));
  assert.deepStrictEqual([...guest.open], [3], 'the host\'s roof, not his own');
});

test('a mended bunker is mended for a friend, and not broken again for one who comes later', () => {
  const { host, guest, run, join } = pair();
  join();
  run();
  host.RC.armyBunker.blast({ x: 3, y: 1, z: 0 }, 13, 650000);
  run();
  const had = guest.mends;
  host.RC.buildingRestoration.restore(host.RC.armyBunker.site);
  run();
  assert.strictEqual(guest.mends, had + 1);
  guest.done.length = 0;
  guest.RC.buildingDamage.clear();          /* as one who comes anew */
  run();
  assert.deepStrictEqual(guest.done.filter(d => /^bunker [0-9]/.test(d)), []);
});

test('a car\'s blow on the bunker is the host\'s to say, and the same for everybody', () => {
  const { host, guest, run, join } = pair();
  join();
  run();
  guest.RC.armyBunker.carHit({ x: 3, y: 0.6, z: 0 }, { x: 1, z: 0 }, 50000);
  run();
  host.RC.armyBunker.carHit({ x: 4, y: 0.6, z: 0 }, { x: 0, z: 1 }, 60000);
  run();
  const blows = done => done.filter(d => d.startsWith('carHit'));
  assert.deepStrictEqual(blows(host.done), ['carHit 3 50000', 'carHit 4 60000']);
  assert.deepStrictEqual(blows(guest.done), blows(host.done));
});

test('a car\'s blow on the bunker is bounded and well formed', () => {
  const { host } = pair();
  const blow = host.RC.lanState.blow;
  assert.ok(blow('bunkerHit', [1, 0.6, 2, 1, 0, 50000]));
  assert.ok(!blow('bunkerHit', [1, 0.6, 2, 1, 0]), 'six numbers');
  assert.ok(!blow('bunkerHit', [1, 0.6, 2, 1, 0, 900000]), 'no harder than a crash can be');
  assert.ok(!blow('bunkerHit', [1, 0.6, 2, 9, 9, 50000]), 'a unit way, not a length');
  assert.ok(!blow('bunkerHit', [1, 0.6, 2, 1, 0, 'hard']), 'numbers');
});

test('a mended bunker forgets the cars that hit it too', () => {
  const { host, guest, run, join } = pair();
  join();
  run();
  host.RC.armyBunker.carHit({ x: 3, y: 0.6, z: 0 }, { x: 1, z: 0 }, 50000);
  run();
  const had = guest.mends;
  host.RC.buildingRestoration.restore(host.RC.armyBunker.site);
  run();
  assert.strictEqual(guest.mends, had + 1, 'mended for the friend');
  guest.done.length = 0;
  guest.RC.buildingDamage.clear();          /* as one who comes anew */
  run();
  assert.deepStrictEqual(guest.done.filter(d => /^carHit/.test(d)), [], 'not hit again');
});
