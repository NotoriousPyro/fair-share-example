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

async function host(t, capacity) {
  const city = dedicated.create({ read, name: 'Test town', capacity });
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

const blows = b => {
  const got = [], doors = [];
  b.lan.define('op', { valid: d => d });
  b.lan.on('op', d => got.push(JSON.parse(JSON.stringify(d))));
  b.lan.define('bunker', { valid: d => d });
  b.lan.on('bunker', d => doors.push(JSON.parse(JSON.stringify(d))));
  return { got, doors };
};

test('damage and bunker doors reach all, and one who comes later', async t => {
  const h = await host(t);
  const a = await join(h), heardA = blows(a);
  a.lan.send('bunker', ['door', 'vault', true]);   /* from the start: 500 m off */
  await pause(50);
  a.lan.send('at', [-44000, 42000]);               /* driven to the bunker */
  a.lan.send('blow', ['hit', [4, 10, 20, 1, 0, 9, 1200]]);
  a.lan.send('blow', ['warhead', [0, 0, 0, 0]]);   /* only the city sets one off */
  a.lan.send('blow', ['blast', [0, 0, 0, 900, 1]]);
  a.lan.send('bunker', ['door', 'vault', true]);
  await until(() => heardA.got.length === 1);
  a.lan.leave();
  await until(() => !h.city.session.players.size);
  const late = browser(h.port), heard = blows(late);
  late.lan.enter(h.url);
  await until(() => heard.got.length === 1 && heard.doors.length === 4);
  assert.deepStrictEqual(heard.got[0], [1, 0, 'hit', [4, 10, 20, 1, 0, 9, 1200]]);
  assert.ok(heard.doors.some(d => d[1] === 'vault' && d[2]));
  await pause(100);
  assert.strictEqual(heard.got.length, 1);
});

test('an empty city mends its buildings and runs the warhead down', () => {
  let now = 0;
  const city = require('../lan-host/dedicated/city.js').create(rules.load(read), () => now);
  const said = [], session = { players: new Map(), send: (p, type, d) => said.push(d),
    broadcast: (type, d) => said.push(d) };
  const player = { id: 2 }, at = { x: 0, y: 0, z: 0, h: 0 };
  const pass = (s, walkers = []) => { now += s * 1000; city.tick(session, walkers); };
  const cradle = { x: -440, y: 0, z: 419, h: 0 };

  city.blow(player, ['hit', [4, 10, 20, 1, 0, 9, 0]]);
  pass(299);
  assert.strictEqual(city.log.length, 1);
  pass(2, [{ x: 12, z: 20 }]);
  assert.strictEqual(city.log.length, 1, 'not while somebody stands there');
  pass(1);
  assert.deepStrictEqual(city.log.map(e => e[0]), ['skip', 'restore']);

  city.bunker(session, player, ['take', 0], at);
  assert.strictEqual(said.length, 0, 'the cradle is 500 m off');
  city.bunker(session, player, ['take', 0], cradle);
  city.bunker(session, player, ['arm'], at);
  city.leave(session, { id: 9 });
  pass(29);
  assert.strictEqual(city.log.length, 2);
  pass(2);                                     /* nobody need be there */
  assert.deepStrictEqual(city.log.slice(2).map(e => e[0]), ['warhead', 'blast', 'furniture']);
  pass(300);
  assert.strictEqual(said.filter(d => d[0] === 'state').pop()[1][0], 1, 'a new one on the cradle');
});

test('a browser breaks its town by the city\'s list and mends it by place', async t => {
  const h = await host(t);
  const a = await join(h);
  const done = [], house = { name: 'house', userData: { size: { x: 8, z: 8 } },
    getWorldPosition: v => Object.assign(v, { x: 10, y: 0, z: 20 }) };
  const RC = { lan: a.lan,
    save: { held: () => false, hold() {}, release() {} },
    core: { scene: { updateMatrixWorld() {}, traverse: fn => fn(house) } },
    player: { standBack() {} },
    buildingDamage: { covers: () => true, bodyOf: o => o, clear() {},
      hit: (body, c, speed) => done.push(['hit', speed]) },
    buildingRestoration: { restore: body => { done.push(['restore', body.name]); return true; } } };
  const THREE = { Vector3: function () {} };
  const context = vm.createContext({ RC, THREE, performance });
  context.window = Object.assign(context, { addEventListener() {} });
  vm.runInContext(source('js/lan/state.js'), context);
  RC.lanState.init();
  a.lan.send('blow', ['hit', [0, 10, 20, 1, 0, 9, 0]]);
  await until(() => done.length === 1);
  h.city.session.broadcast('op', [1, 1, 'mend', [10, 20, 2]]);
  await until(() => done.length === 2);
  assert.deepStrictEqual(done, [['hit', 9], ['restore', 'house']]);
});

test('the city decides who gets loot, and a fresh neighbour stays broken', () => {
  let now = 0;
  const game = rules.load(read);
  const world = require('../lan-host/dedicated/world.js').create(game, () => now);
  const said = [], session = { players: new Map(), send: (p, type, d) => said.push([p.id, type, d]),
    broadcast: (type, d) => said.push([0, type, d]) };
  const can = game.ammoCaches.layout(world.seed)[0], bank = game.data.pois.bank;
  const last = () => JSON.parse(JSON.stringify(said.splice(0)));

  world.actions.cachetake(session, { id: 9 }, can.id, { x: can.x + 50, z: can.z });
  assert.deepStrictEqual(last(), []);
  world.actions.cachetake(session, { id: 9 }, can.id, can);
  world.actions.cachetake(session, { id: 2 }, can.id, can);
  assert.deepStrictEqual(last(), [[0, 'cachegone', [can.id, 9]]]);
  world.actions.heist(session, { id: 9 }, [1, 0], bank);
  world.actions.heist(session, { id: 2 }, [1, 0], bank);
  assert.deepStrictEqual(last(), [[0, 'heist', [1, 9]], [2, 'heist', [1, 0]]]);
  world.actions.guns(session, { id: 2 }, [0, 90]);
  world.actions.alarm(session, { id: 2 }, ['10,20', 0], { x: 10, z: 20 });
  last();
  now = 30000;                                  /* the timer runs with nobody there */
  world.welcome(session, { id: 3 });
  const heard = last().filter(m => /cachegone|heist|alarm|guns/.test(m[1]));
  assert.deepStrictEqual(heard, [[3, 'cachegone', [can.id, 0]], [3, 'heist', [1, 0]],
    [3, 'alarm', ['10,20', 30]], [3, 'guns', [0, 60]]]);

  world.city.blow({ id: 2 }, ['hit', [4, 10, 20, 1, 0, 9, 0]]);
  now += 299000;
  world.city.blow({ id: 2 }, ['hit', [5, 20, 20, 1, 0, 9, 0]]);
  now += 2000;
  world.city.tick(session, []);
  assert.deepStrictEqual(world.city.log.map(e => [e[0], e[1][0]]),
    [['skip', undefined], ['hit', 5], ['restore', 4]]);
});
