'use strict';
/* The city the host program runs itself, driven by the browser's own adapter
 * (js/lan/session.js) over real sockets. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const web = require('../lan-host/server.js');
const dedicated = require('../lan-host/dedicated/index.js');
const rules = require('../lan-host/dedicated/rules.js');
const pack = require('../lan-host/package.js');

const root = path.join(__dirname, '..');
const read = web.fromFolder(root);
const source = name => fs.readFileSync(path.join(root, name), 'utf8');
const pause = ms => new Promise(done => setTimeout(done, ms));
async function until(check) {
  for (let i = 0; i < 200; i++) { if (check()) return; await pause(10); }
  assert.fail('waited in vain for ' + check);
}

/* town: its traffic and police too, which take a while to start */
async function host(t, capacity, town = false) {
  const city = dedicated.create({ read, name: 'Test town', capacity, town });
  let port;
  const server = web.create({ read, hosts: () => ['127.0.0.1:' + port], city: () => city });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  t.after(() => { city.stop(); server.close(); server.closeAllConnections(); });
  return { city, port, url: 'ws://127.0.0.1:' + port + '/city' };
}

/* a browser as far as session.js and motion.js need one */
function browser(port) {
  class Socket extends WebSocket {
    constructor(url) { super(url, { headers: { origin: 'http://127.0.0.1:' + port } }); }
  }
  const window = { RC: {} };
  vm.createContext(Object.assign(window, { window, performance, crypto, WebSocket: Socket, setTimeout, clearTimeout }));
  vm.runInContext(source('js/lan/motion.js'), window);
  vm.runInContext(source('js/lan/session.js'), window);
  const lan = window.RC.lan, seen = { rows: [], leaves: [], ends: [], here: null, names: null, clock: null };
  lan.define('here', { valid: d => d });
  lan.define('names', { valid: d => d });
  lan.define('clock', { valid: d => d });
  lan.on('here', d => { seen.here = d; });
  lan.on('names', d => { seen.names = d; });
  lan.on('clock', d => { seen.clock = d; });
  lan.on('leave', id => seen.leaves.push(id));
  lan.on('end', why => seen.ends.push(why));
  /* a picture has the near ones and, now and then, the far: as the game does */
  lan.on('motion', d => { seen.rows = seen.rows.filter(r => !d.some(n => n[0] === r[0])).concat(d); });
  return { lan, seen, row: id => seen.rows.find(r => r[0] === id) };
}

async function join(h) {
  const b = browser(h.port);
  b.lan.enter(h.url);
  await until(() => b.lan.id && b.seen.here);
  return b;
}

test('the server walks its players, and no browser is the host', async t => {
  const h = await host(t);
  const a = await join(h), b = await join(h);
  assert.deepStrictEqual([a.lan.id, b.lan.id], [2, 3]);
  assert.strictEqual(a.lan.seed, b.lan.seed);
  assert.strictEqual(a.lan.role, 'guest');
  await until(() => a.lan.peers.length === 1 && b.row(2));
  assert.deepStrictEqual([[...a.lan.peers], [...b.lan.peers]], [[3], [2]]);

  const from = b.row(2)[2];
  /* a step of 1.2 m in 100 ms is more than anybody runs */
  a.lan.motion([1, 1, 0, [1200, 0, 100]]);
  await until(() => b.row(2)[7] === 1);
  const gone = (b.row(2)[2] - from) / 1000;
  assert.ok(gone > 0.1 && gone <= rules.SPEED.run * 0.1 + 0.01, 'walked ' + gone);

  a.lan.send('names', 'Ann');
  b.lan.send('names', 'ann');
  await until(() => b.seen.names && b.seen.names[3] === 'ann 2');
});

test('the city goes on when everybody has left', async t => {
  const h = await host(t);
  const a = await join(h), b = await join(h);
  const seed = a.lan.seed;
  b.lan.leave();
  await until(() => a.seen.leaves.length === 1 && h.city.info().players === 1);
  a.lan.send('leaf', ['home-1', 0, -1, 100]);
  await until(() => h.city.info().players === 1);
  await pause(50);
  a.lan.leave();
  await until(() => h.city.info().players === 0);
  await pause(120);
  const again = browser(h.port);
  const doors = [];
  again.lan.define('leaf', { valid: d => d });
  again.lan.on('leaf', d => doors.push(d));
  again.lan.enter(h.url);
  await until(() => again.lan.id && doors.length && again.seen.clock !== null);
  assert.strictEqual(again.lan.seed, seed);
  assert.strictEqual(again.lan.id, 2);
  assert.ok(again.seen.clock >= 0.1, 'the clock went on: ' + again.seen.clock);
});

test('32 players walk in one city, and a left seat is given out again', async t => {
  const h = await host(t);
  const all = [];
  for (let i = 0; i < 32; i++) all.push(await join(h));
  const [first, fifth, last] = [all[0], all[3], all[31]];
  assert.deepStrictEqual([fifth.lan.id, last.lan.id, last.lan.capacity], [5, 33, 32]);
  await until(() => first.row(33) && last.row(2) && first.lan.peers.length === 31);
  const from = [first.row(5)[2], first.row(33)[2]];
  fifth.lan.motion([1, 1, 0, [120, 0, 100]]);
  last.lan.motion([1, 1, 0, [120, 0, 100]]);
  await until(() => first.row(5)[7] === 1 && first.row(33)[7] === 1);
  assert.ok(first.row(5)[2] > from[0] && first.row(33)[2] > from[1]);
  last.lan.send('names', 'Zed');
  await until(() => first.seen.names && first.seen.names[33] === 'Zed');

  const late = browser(h.port);
  late.lan.enter(h.url);
  await until(() => late.seen.ends.length);
  assert.strictEqual(late.seen.ends[0], 'The city is full: 32 of 32 players');
  const old = first.lan.generation(5);
  fifth.lan.leave();
  await until(() => h.city.info().players === 31);
  const next = await join(h);
  assert.strictEqual(next.lan.id, 5);
  await until(() => first.lan.generation(5) > old && first.row(5) && first.row(5)[1] === first.lan.generation(5));
  assert.strictEqual(first.row(5)[7], 0, 'the one before is forgotten');
});

test('a full city says so, and a stopped one ends the game', async t => {
  const h = await host(t, 3);
  const a = await join(h);
  await join(h); await join(h);
  const late = browser(h.port);
  late.lan.enter(h.url);
  await until(() => late.seen.ends.length);
  assert.strictEqual(late.seen.ends[0], 'The city is full: 3 of 3 players');
  h.city.stop();
  await until(() => a.seen.ends.length);
  assert.strictEqual(a.lan.role, null);
});

test('only pages from this server get in, with small messages', async t => {
  const h = await host(t);
  const open = (headers, say) => new Promise(done => {
    const socket = new WebSocket(h.url, { headers });
    let opened = false;
    socket.onopen = () => { opened = true; if (say) socket.send(say); };
    socket.onclose = () => done(opened);
    socket.onerror = () => {};
  });
  assert.strictEqual(await open({ origin: 'http://evil.example' }), false);
  assert.strictEqual(await open({}), false);
  const origin = { origin: 'http://127.0.0.1:' + h.port };
  assert.strictEqual(await open(origin, 'x'.repeat(5000)), true);
  assert.strictEqual(await open(origin, '{"t":"m"}'), true);
  assert.strictEqual(h.city.info().players, 0);
});

test('the walking speeds are the game’s, and the packaged program has every module', () => {
  assert.strictEqual(rules.SPEED.run, Number(/var RUN_SPEED = ([\d.]+)/.exec(source('js/player.js'))[1]));
  assert.strictEqual(rules.SPEED.crouch,
    Number(/playerCrouch\.SPEED = ([\d.]+)/.exec(source('js/models/player-crouch.js'))[1]));
  const bundle = pack.bundle();
  for (const [, id] of bundle.matchAll(/require\('(\.\/[^']+)'\)/g)) {
    assert.ok(bundle.includes(`modules['${id}'] =`), id);
  }
  assert.ok(!bundle.includes("require('./transport.js')"));
});

test('a player who drove off and got out is not pulled back', async t => {
  const h = await host(t);
  const a = await join(h), b = await join(h);
  await until(() => b.row(2));
  /* what motion.js sends while he drives */
  a.lan.send('at', [-49700, -19070]);
  await until(() => b.row(2)[4] === -190700);
  a.lan.motion([1, 1, 0, [100, 0, 100]]);
  await until(() => b.row(2)[7] === 1);
  assert.strictEqual(b.row(2)[4], -190700);
  assert.ok(b.row(2)[2] > -497000 && b.row(2)[2] <= -496900, 'walks on from there: ' + b.row(2)[2]);
});

test('upstairs is upstairs to the others, and nobody is put on another', async t => {
  const h = await host(t);
  const a = await join(h), b = await join(h);
  await until(() => b.row(2));
  a.lan.send('up', 310);
  await until(() => b.row(2)[3] === 3100);
  /* the second walks to where the next would have started */
  const third = await join(h), spot = third.seen.here;
  third.lan.leave();
  await until(() => h.city.info().players === 2);
  b.lan.send('at', [Math.round(spot.x * 100), Math.round(spot.z * 100)]);
  await until(() => Math.abs(a.row(3)[2] / 1000 - spot.x) < 0.02);
  const next = await join(h);
  assert.ok(Math.hypot(next.seen.here.x - spot.x, next.seen.here.z - spot.z) >= 0.8);
});

test('a browser that comes back is in the city once, where it was', async t => {
  const h = await host(t);
  const a = await join(h), b = await join(h);
  await until(() => a.row(3));
  b.lan.send('at', [-48000, -18000]);
  await until(() => a.row(3)[2] === -480000);
  /* its connection is lost without a word, and it joins again */
  b.seen.here = null;
  b.lan.enter(h.url);
  await until(() => b.seen.here);
  assert.deepStrictEqual([b.seen.here.x, b.seen.here.z], [-480, -180]);
  await until(() => a.lan.peers.length === 1);
  assert.strictEqual(h.city.info().players, 2);
});

test('the city keeps fences, gates and railings for all, and mends what nobody is near', async t => {
  const h = await host(t);
  const heard = b => { const got = []; b.lan.define('garden', { valid: d => d });
    b.lan.on('garden', d => got.push([...d])); return got; };
  const a = await join(h), b = await join(h), toB = heard(b);
  a.lan.send('garden', [1, 7, 1]);
  a.lan.send('garden', [0, 2, 1]);
  a.lan.send('garden', [3, 4, 0]);
  a.lan.send('garden', [2, 7, 0]);          /* only the city mends */
  await until(() => toB.length === 3);
  const late = browser(h.port), toLate = heard(late);
  late.lan.enter(h.url);
  await until(() => toLate.length === 3);
  assert.deepStrictEqual(toLate.sort(), [[0, 2, 1], [1, 7, 1], [3, 4, 0]]);

  const told = [], session = { broadcast: (type, d) => told.push([...d]) };
  h.city.world.mend(session, [{ x: 0, z: 0 }]);
  assert.strictEqual(told.length, 0, 'not at once');
  let now = 0;
  const world = require('../lan-host/dedicated/world.js').create(rules.load(read), () => now);
  world.actions.garden(session, {}, [1, 7, 1], { x: 100, z: 100 });
  told.length = 0;
  now = 121000;
  world.mend(session, [{ x: 110, z: 100 }]);
  assert.strictEqual(told.length, 0, 'someone is looking');
  world.mend(session, [{ x: 400, z: 100 }]);
  assert.deepStrictEqual(told, [[2, 7, 0]]);
});

test('traffic and passers-by live round players far apart, the police know who did what, and all goes on without the first', async t => {
  const h = await host(t, 4, true);
  const seen = new Map();
  async function player() {
    const b = await join(h), got = { cars: 0, people: 0, stars: 0, parts: [] };
    b.lan.define('town', { valid: d => d });
    /* a picture comes in parts, each [tick, i, of, stars, kind, rows] */
    b.lan.on('town', d => {
      if (d[1] === 0) got.parts = [];
      got.parts.push(d);
      if (got.parts.length !== d[2]) return;
      const count = kind => got.parts.reduce((n, p) => n + (p[4] === kind ? p[5].length : 0), 0);
      Object.assign(got, { cars: count(0), people: count(2), stars: d[3] });
    });
    seen.set(b, got);
    return b;
  }
  const long = async check => {
    for (let i = 0; i < 3000; i++) { if (check()) return; await pause(10); }
    assert.fail('waited in vain for ' + check);
  };
  const a = await player(), b = await player();
  b.lan.send('at', [-30000, -30000]);
  await long(() => seen.get(a).cars && seen.get(a).people && seen.get(b).cars);
  b.lan.send('crime', ['personHarm', { victim: 'pedestrian', impactKmh: 40, witnessCount: 3 }]);
  await long(() => seen.get(b).stars > 0);
  assert.strictEqual(seen.get(a).stars, 0);
  a.lan.leave();
  await until(() => b.lan.peers.length === 0);
  const got = seen.get(b);
  got.cars = 0;
  await long(() => got.cars);
  assert.ok(got.stars > 0, 'still wanted');
});

test('a barn door one opens is open for the others, and for who comes later', async t => {
  const h = await host(t);
  async function friend() {
    const b = browser(h.port), doors = [];
    b.lan.define('farmdoor', { valid: d => d });
    b.lan.on('farmdoor', d => doors.push(Array.from(d)));
    b.lan.define('again', { valid: d => d });
    b.lan.enter(h.url);
    await until(() => b.lan.id && b.seen.here);
    return { lan: b.lan, doors };
  }
  const a = await friend(), b = await friend();
  a.lan.send('farmdoor', [2, 1, 1]);
  await until(() => b.doors.length === 1);
  const c = await friend();
  await until(() => c.doors.length === 1);
  assert.deepStrictEqual([b.doors[0], c.doors[0]], [[2, 1, 1], [2, 1, 1]]);
  c.lan.send('again', 1);
  await until(() => c.doors.length === 2);

  a.lan.send('farmdoor', [2, 1, 0]);
  await until(() => b.doors.length === 2);
  const d = await friend();
  await pause(100);
  assert.deepStrictEqual(d.doors, []);
});
