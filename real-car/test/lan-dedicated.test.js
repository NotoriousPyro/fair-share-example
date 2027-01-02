'use strict';
/* The city the host program runs itself, driven by the browser's own adapter
 * (js/lan/session.js) over real sockets. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const web = require('../lan-host/server.js');
const dedicated = require('../lan-host/dedicated/index.js');
const rules = require('../lan-host/dedicated/rules.js');
const pack = require('../lan-host/package.js');
const places = require('../lan-host/dedicated/places.js');
const surveys = require('./surveys.js');
const loadScript = require('./helpers/load-script.js');

const GAME = rules.load(name => web.fromFolder(path.join(__dirname, '..'))(name));
/* a house, the one next door and a barn, by their numbers */
const TOWN = [...GAME.buildingRegistry.catalogue()].map(([id, b]) => ({ id, ...b }));
const houses = TOWN.filter(b => b.model === 'buildings.house');
const HOUSE_AT = houses[0];
const HOUSE = HOUSE_AT.id;
const BESIDE = houses.slice(1).sort((a, b) =>
  Math.hypot(a.x - HOUSE_AT.x, a.z - HOUSE_AT.z) - Math.hypot(b.x - HOUSE_AT.x, b.z - HOUSE_AT.z))[0];
const BARN = TOWN.find(b => b.model === 'nature.barn').id;

const BLUE = 'buildings.blueHouse -150,-450';
const blueHouse = () => surveys(BLUE, -150, -450);
/* a home's own x, z as the place in the world, `high` m over its ground */
const inside = (home, x, z, high = home.floors[0].y) =>
  ({ ...places.out(home.at, x, z), y: home.at.y + high });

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
  loadScript.run(source('js/lan/motion.js'), window);
  loadScript.run(source('js/lan/session.js'), window);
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

test('the city goes on when everybody has left', { timeout: 120000 }, async t => {
  /* with its town, which measures the doors */
  const h = await host(t, undefined, true);
  const a = await join(h), b = await join(h);
  const seed = a.lan.seed;
  a.lan.send('at', [-15000, -45700]);              /* at the blue house's door */
  const opened = [];
  b.lan.define('leaf', { valid: d => d });
  b.lan.on('leaf', d => opened.push(d));
  for (let i = 0; i < 300 && !opened.length; i++) {
    a.lan.send('leaf', ['buildings.blueHouse -150,-450', 0, -1, 100]);
    await h.city.population.hurry(20);                 /* the house is measured in town time */
    await pause(20);
  }
  assert.ok(opened.length, 'the front door opens');
  b.lan.leave();
  await until(() => a.seen.leaves.length === 1 && h.city.info().players === 1);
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

/* a browser's socket by hand, to choose how its frames arrive */
async function wire(t, port) {
  const socket = net.connect(port, '127.0.0.1');
  t.after(() => socket.destroy());
  socket.setNoDelay(true);
  socket.write('GET /city HTTP/1.1\r\nHost: 127.0.0.1:' + port + '\r\nOrigin: http://127.0.0.1:' + port +
    '\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\n' +
    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n');
  await new Promise(done => socket.once('data', done));
  socket.resume();
  return socket;
}

/* one masked text frame of exactly that many bytes, if any are asked for */
function masked(message, bytes = 0) {
  const body = Buffer.from(JSON.stringify(message).padEnd(bytes));
  const size = body.length < 126 ? [0x80 | body.length] : [0x80 | 126, body.length >> 8, body.length & 255];
  /* a mask of zeroes leaves the text as it is */
  return Buffer.concat([Buffer.from([0x81, ...size, 0, 0, 0, 0]), body]);
}

test('messages round 127 bytes arrive once each, whole or split, and the player stays', async t => {
  const h = await host(t);
  const got = [];
  h.city.snapshot.at = (player, data) => got.push(data[0]);
  const socket = await wire(t, h.port);
  socket.write(masked({ t: 'hello' }));
  await until(() => h.city.session.players.size === 1);
  const sent = [];
  for (const bytes of [125, 126, 127, 128]) {
    const frame = masked({ t: 'at', d: [bytes, 0] }, bytes);
    socket.write(frame);
    /* again in two parts, the first ending inside the frame's head */
    socket.write(frame.subarray(0, 3));
    await pause(20);
    socket.write(Buffer.concat([frame.subarray(3), masked({ t: 'at', d: [-bytes, 0] })]));
    sent.push(bytes, bytes, -bytes);
  }
  await until(() => got.length >= sent.length);
  assert.deepStrictEqual(got, sent);
  assert.strictEqual(h.city.session.players.size, 1);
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
  const game = rules.load(read), { pieces, gates } = game.gardenBoundaries.layout;
  const drive = p => a.lan.send('at', [Math.round(p.x * 100), Math.round(p.z * 100)]);
  a.lan.send('garden', [1, 7, 1]);          /* from the start: nowhere near */
  drive(pieces[7]);
  a.lan.send('garden', [1, 7, 1]);
  drive(gates[2]);
  a.lan.send('garden', [0, 2, 1]);
  drive(places.out(game.outerSuburb.homes[2], -3, 7));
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
  const { x, z } = pieces[7];
  world.actions.garden(session, {}, [1, 7, 1], { x, z });
  told.length = 0;
  now = 121000;
  world.mend(session, [{ x: x + 10, z }]);
  assert.strictEqual(told.length, 0, 'someone is looking');
  world.mend(session, [{ x: x + 300, z }]);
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
  const hit = ['hit', [HOUSE, 10, 20, 1, 0, 9, 1200]];
  const a = await join(h), heardA = blows(a);
  a.lan.send('bunker', ['door', 'vault', true]);   /* from the start: 500 m off */
  await pause(50);
  a.lan.send('at', [-44000, 42000]);               /* driven to the bunker */
  a.lan.send('blow', hit);
  a.lan.send('blow', ['warhead', [0, 0, 0, 0]]);   /* only the city sets one off */
  a.lan.send('blow', ['blast', [0, 0, 0, 900, 1]]);
  a.lan.send('bunker', ['door', 'vault', true]);
  await until(() => heardA.got.length === 1);
  a.lan.leave();
  await until(() => !h.city.session.players.size);
  const late = browser(h.port), heard = blows(late);
  late.lan.enter(h.url);
  await until(() => heard.got.length === 1 && heard.doors.length === 4);
  assert.deepStrictEqual(heard.got[0], [1, 0, ...hit]);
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
  assert.strictEqual(city.log.length, 0, 'no building has that number');
  city.blow(player, ['hit', [HOUSE, 10, 20, 1, 0, 9, 0]]);
  pass(299);
  assert.strictEqual(city.log.length, 1);
  pass(2, [{ x: HOUSE_AT.x + 20, z: HOUSE_AT.z }]);
  assert.strictEqual(city.log.length, 1, 'not while somebody stands there');
  pass(1);
  assert.deepStrictEqual(city.log.map(e => e[0]), ['skip', 'restore']);

  city.bunker(session, player, ['take', 0], at);
  assert.strictEqual(said.length, 0, 'the cradle is 500 m off');
  city.bunker(session, player, ['take', 0], cradle);
  city.bunker(session, player, ['arm'], at);          /* never pressed */
  city.bunker(session, player, ['press'], at);
  now += 60;
  city.bunker(session, player, ['arm'], at);          /* too soon */
  now += 7000;
  city.bunker(session, player, ['arm'], at);          /* too late */
  pass(31);
  assert.strictEqual(city.log.length, 2, 'not armed yet');
  city.bunker(session, player, ['press'], at);
  pass(1);
  city.bunker(session, player, ['arm'], at);
  city.bunker(session, player, ['arm'], at);          /* once is enough */
  city.leave(session, { id: 9 });
  pass(29);
  assert.strictEqual(city.log.length, 2);
  pass(2);                                     /* nobody need be there */
  assert.deepStrictEqual(city.log.slice(2, 5).map(e => e[0]), ['warhead', 'furniture', 'bunker']);
  pass(5);
  assert.ok(city.log.length > 5 && city.log.slice(5).every(e => e[0] === 'wave'), 'and the front sets out');
  pass(300);
  assert.strictEqual(said.filter(d => d[0] === 'state').pop()[1][0], 1, 'a new one on the cradle');
});

test('the city mends the bunker once it is left alone, and later comers see it whole', () => {
  let now = 0;
  const city = require('../lan-host/dedicated/city.js').create(rules.load(read), () => now);
  const heard = [], player = { id: 2 };
  const told = [];
  const session = { players: new Set(), broadcast: (type, m) => told.push(m), send: (p, type, m) => heard.push(m) };
  const pass = (s, walkers = []) => { now += s * 1000; city.tick(session, walkers); };
  const at = [-440, 1, 430, 12, 900000], far = [0, 1, 0, 12, 900000];

  city.bunker(session, player, ['door', 'vault', true], { x: -440, z: 430 });
  city.blow(player, ['bunker', far]);
  city.blow(player, ['bunker', at]);
  pass(301, [{ x: -440, z: 430 }]);
  assert.strictEqual(city.log.length, 2, 'not while somebody stands there');
  pass(1);
  assert.deepStrictEqual(city.log.map(e => e[0]), ['bunker', 'skip', 'restore']);
  assert.deepStrictEqual(told.filter(m => m[0] === 'door').slice(-3),
    [['door', 'front', false], ['door', 'vault', false], ['door', 'back', false]]);
  city.welcome(session, player);
  assert.deepStrictEqual(heard.splice(0).filter(m => m[0] === 'door' && m[2]), [], 'shut for a later comer');
  session.players.add(player);
  pass(1);
  assert.deepStrictEqual(heard.map(m => m.slice(2, 4)), [['bunker', far], ['skip', []], ['restore', [-1]]]);
});

test('the city mends the bunker after a car has hit it, and later comers see it whole', () => {
  let now = 0;
  const city = require('../lan-host/dedicated/city.js').create(rules.load(read), () => now);
  const heard = [], player = { id: 2 }, told = [];
  const session = { players: new Set(), broadcast: (type, m) => told.push(m), send: (p, type, m) => heard.push(m) };
  const pass = (s, walkers = []) => { now += s * 1000; city.tick(session, walkers); };
  const at = [-440, 0.6, 450, -1, 0, 50000], far = [0, 0.6, 0, -1, 0, 50000];

  city.blow(player, ['bunkerHit', far]);
  city.blow(player, ['bunkerHit', at]);
  city.blow(player, ['bunkerHit', [-440, 0.6, 450, -1, 0, 900000]]);   /* too hard: refused */
  assert.strictEqual(city.log.length, 2, 'the far one is not the bunker\'s');
  pass(301, [{ x: -440, z: 430 }]);
  assert.strictEqual(city.log.length, 2, 'not while somebody stands there');
  pass(1);
  assert.deepStrictEqual(city.log.map(e => e[0]), ['bunkerHit', 'skip', 'restore']);
  assert.deepStrictEqual(told.filter(m => m[0] === 'door').slice(-3),
    [['door', 'front', false], ['door', 'vault', false], ['door', 'back', false]]);
  city.welcome(session, player);
  heard.splice(0);
  session.players.add(player);
  pass(1);
  assert.deepStrictEqual(heard.map(m => m.slice(2, 4)), [['bunkerHit', far], ['skip', []], ['restore', [-1]]]);
});

test('each browser mends the same building, whatever order its town stands in', async t => {
  const h = await host(t);
  const next = BESIDE;                          /* the house next door */
  async function town(order) {
    const a = await join(h), done = [];
    const at = { [HOUSE]: HOUSE_AT, [next.id]: next };
    const houses = [HOUSE, next.id].map(id => {
      const house = Object.assign(new THREE.Group(), { name: 'house' });
      house.position.set(at[id].x, 0, at[id].z);
      house.userData.size = { x: 8, z: 8 };
      house.updateMatrixWorld();
      return Object.assign(house, { number: id });
    });
    if (order < 0) houses.reverse();
    const RC = { lan: a.lan,
      save: { held: () => false, hold() {}, release() {} },
      core: { scene: { updateMatrixWorld() {}, traverse: fn => houses.forEach(fn) } },
      player: { standBack() {} },
      armyBunker: { blast() {}, mend: () => done.push(['bunker back']) },
      furnitureImpact: { blast() {}, clear() {}, restore: body => done.push(['furniture back', body.number]) },
      buildingDamage: { covers: () => true, bodyOf: o => o, clear() {},
        hit: body => done.push(['hit', body.number]) },
      /* nothing of the second one's walls was broken, say */
      buildingRestoration: { restore: body => { done.push(['restore', body.number]); return body.number !== next.id; } } };
    const context = vm.createContext({ RC, THREE, performance });
    context.window = Object.assign(context, { addEventListener() {} });
    loadScript.run(source('js/world/building-registry.js'), context);
    loadScript.run(source('js/lan/collapse-state.js'), context);
    loadScript.run(source('js/lan/state.js'), context);
    RC.lanState.init();
    return { lan: a.lan, done };
  }
  const first = await town(1), second = await town(-1);
  first.lan.send('blow', ['hit', [HOUSE, 10, 20, 1, 0, 9, 0]]);
  await until(() => second.done.length === 2);
  first.lan.send('blow', ['hit', [next.id, 10, 20, 1, 0, 9, 0]]);
  await until(() => second.done.length === 3);
  h.city.session.broadcast('op', [1, 2, 'restore', [HOUSE]]);
  h.city.session.broadcast('op', [1, 3, 'restore', [next.id]]);
  h.city.session.broadcast('op', [1, 4, 'restore', [-1]]);
  await until(() => second.done.length === 7 && first.done.length === 7);
  for (const g of [first, second]) {
    /* the first 'bunker back' is the town being made new */
    assert.deepStrictEqual(g.done, [['bunker back'], ['hit', HOUSE], ['hit', next.id], ['restore', HOUSE],
      ['restore', next.id], ['furniture back', next.id], ['bunker back']]);
  }
});

test('only the building left alone long enough mends, also for one who comes later', () => {
  let now = 0;
  const city = require('../lan-host/dedicated/city.js').create(GAME, () => now);
  const heard = [], session = { players: new Map(), broadcast() {},
    send: (p, type, d) => heard.push(d.slice(2, 4)) };
  const player = { id: 2 }, pass = s => { now += s * 1000; city.tick(session, []); };
  city.blow(player, ['hit', [HOUSE, 1, 2, 0, 1, 9, 0]]);
  pass(200);
  city.blow(player, ['hit', [BESIDE.id, 1, 2, 0, 1, 9, 0]]);
  pass(101);
  assert.deepStrictEqual(city.log.map(e => e[0]), ['skip', 'hit', 'restore']);
  session.players.set(3, { id: 3 });
  pass(0);
  assert.deepStrictEqual(heard, [['skip', []], ['hit', [BESIDE.id, 1, 2, 0, 1, 9, 0]], ['restore', [HOUSE]]]);

  /* a blast between them: shown until both stand again */
  const mid = { x: (HOUSE_AT.x + BESIDE.x) / 2, z: (HOUSE_AT.z + BESIDE.z) / 2 };
  city.blow(player, ['blast', [mid.x, 1, mid.z, 20, 1000]]);
  city.blow(player, ['hit', [HOUSE, 1, 2, 0, 1, 9, 0]]);
  pass(400);
  assert.strictEqual(city.log[3][0], 'blast');
  for (let i = 0; i < 40; i++) pass(1);
  assert.strictEqual(city.log[3][0], 'skip');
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
  const where = place => places.out(place, ...places.BANK[1]);
  const drawer = where(game.data.placements.find(p => p.poi === 'bank'));
  const blue = 'buildings.blueHouse -150,-450', house = { x: -150, z: -450 };
  const gun = { x: places.GUNS[1][0], z: places.GUNS[1][1] };
  world.actions.heist(session, { id: 9 }, [1, 0], drawer);
  world.actions.heist(session, { id: 12 }, [1, 0], drawer);
  assert.deepStrictEqual(last(), [[0, 'heist', [1, 9]], [12, 'heist', [1, 0]]]);
  world.actions.pickup(session, { id: 9 }, [1, 1], bank);   /* from afar */
  assert.deepStrictEqual(last(), []);
  world.actions.pickup(session, { id: 9 }, [1, 1], gun);
  world.actions.pickup(session, { id: 12 }, [1, 1], gun);   /* at the same time */
  assert.deepStrictEqual(last(), [[9, 'pickup', [1, 1]], [0, 'guns', [0, 60, 0]], [12, 'guns', [0, 60, 0]]]);
  world.actions.alarm(session, { id: 2 }, [blue, 0], house);
  last();
  now = 30000;                                  /* the timer runs with nobody there */
  world.welcome(session, { id: 3 });
  const heard = last().filter(m => /cachegone|heist|alarm|guns/.test(m[1]));
  assert.deepStrictEqual(heard, [[3, 'cachegone', [can.id, 0]], [3, 'heist', [1, 0]],
    [3, 'alarm', [blue, 30]], [3, 'guns', [0, 30, 0]]]);

  world.city.blow({ id: 2 }, ['hit', [HOUSE, 10, 20, 1, 0, 9, 0]]);
  now += 299000;
  world.city.blow({ id: 2 }, ['hit', [BESIDE.id, 20, 20, 1, 0, 9, 0]]);
  now += 2000;
  world.city.tick(session, []);
  assert.deepStrictEqual(world.city.log.map(e => [e[0], e[1][0]]),
    [['skip', undefined], ['hit', BESIDE.id], ['restore', HOUSE]]);
});

test('traffic and passers-by live round players far apart, the police know who did what, and all goes on without the first', { timeout: 120000 }, async t => {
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
  /* the town is driven forward, not waited for */
  const long = async check => {
    for (let i = 0; i < 3000; i++) {
      if (check()) return;
      await h.city.population.hurry(5);
      await pause(10);
    }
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

/* A player's move reaches the town thread on the host's tick, whose timer
   fires late under load. Before a claim: let the server read the move, then
   flush it with that tick and drive one town step, whose answer says the
   town has it. */
async function townHears(population) {
  await pause(30);
  population.tick();
  await population.hurry(1);
}

/* walk to a vehicle of the town that has come to a halt and claim it: its
   traffic id. `cars()` gives the newest picture's rows, [id, type, colour,
   x, z, ...], and `said` what the town has answered so far. */
async function claimStanding(who, cars, said, long, population) {
  let before = new Map(), id = 0;
  await long(() => {
    const won = said.find(d => d[1] === 1);
    if (won) return (id = won[0]);
    const now = cars();
    const row = [...now.values()].find(r => {
      const was = before.get(r[0]);
      return r[1] !== 4 && was && was !== r && was[3] === r[3] && was[4] === r[4];
    });
    if (row) {
      who.lan.send('at', [row[3] * 10, row[4] * 10]);
      townHears(population).then(() => who.lan.send('hijack', [row[0], 0]));
    }
    before = new Map(now);
    return false;
  }, 300);
  return id;
}

test('a town vehicle is taken from its driver: one claim at a time, one theft, no second copy', { timeout: 180000 }, async t => {
  const h = await host(t, 4, true);
  /* the town is driven forward, not waited for */
  const long = async (check, every = 10) => {
    for (let i = 0; i * every < 60000; i++) {
      if (check()) return;
      await h.city.population.hurry(5);
      await pause(every);
    }
    assert.fail('waited in vain for ' + check);
  };
  async function player() {
    const b = await join(h), got = { cars: new Map(), said: [], pulls: 0, wear: [] };
    for (const type of ['town', 'hijack', 'pull', 'wear']) b.lan.define(type, { valid: d => d });
    /* a picture comes in parts, each [tick, i, of, stars, kind, rows] */
    let parts = [];
    b.lan.on('town', d => {
      if (d[1] === 0) parts = [];
      parts.push(d);
      if (parts.length === d[2]) got.cars = new Map(parts.filter(p => p[4] === 0).flatMap(p => p[5]).map(r => [r[0], r]));
    });
    b.lan.on('hijack', d => got.said.push(d));
    b.lan.on('pull', () => got.pulls++);
    b.lan.on('wear', d => got.wear.push(String(d)));
    return Object.assign(b, { got });
  }
  const a = await player(), b = await player();
  await long(() => a.got.cars.size);
  let rows = a.got.cars;
  const ask = async (who, id) => {
    const before = who.got.said.length, row = who.got.cars.get(id) || rows.get(id);
    rows = new Map([...rows, ...who.got.cars]);
    who.lan.send('at', [row[3] * 10, row[4] * 10]);
    await townHears(h.city.population);
    who.lan.send('hijack', [id, 0]);
    /* The answer goes to one player as a droppable text, and transport.js
       drops those while its pings go unanswered, so one press can go
       unanswered; a player presses again. The walkers the town knows do
       not move meanwhile, so the bare claim asks the same question. */
    let asked = 0;
    await long(() => {
      if (who.got.said.length > before) return true;
      if (++asked % 20 === 0) who.lan.send('hijack', [id, 0]);
      return false;
    });
    return who.got.said[who.got.said.length - 1][1];
  };
  const id = await claimStanding(a, () => a.got.cars, a.got.said, long, h.city.population);
  assert.strictEqual(await ask(b, id), 0, 'one at a time');
  /* the first is cut off at the door: it is the other's to take */
  a.lan.leave();
  await until(() => b.lan.peers.length === 0);
  await long(() => b.got.cars.has(id));
  assert.strictEqual(await ask(b, id), 1);
  const c = await player();
  await long(() => c.got.cars.has(id));
  b.lan.send('hijack', [id, -1]);
  await long(() => c.got.cars.get(id)[6] & 256 && c.got.pulls);
  /* cut off with the driver out: they are not pulled out a second time */
  b.lan.leave();
  await until(() => c.lan.peers.length === 0);
  assert.strictEqual(await ask(c, id), 2, 'already emptied');
  const row = c.got.cars.get(id);
  const drive = [row[1], row[2], row[3] * 10, 0, row[4] * 10, row[5], 1, id, row[3] * 10, row[4] * 10, 0, 0, 0];
  await long(() => {
    if (!c.got.cars.has(id)) return true;
    c.lan.send('car', drive);
    return false;
  }, 100);
  /* whoever joins afterwards hears of the knocks, also a second time */
  const d = await player();
  await long(() => {
    if (d.got.cars.size && d.got.wear.length) return true;
    c.lan.send('car', drive);
    c.lan.send('wear', [id, '{"health":60}']);
    return false;
  }, 100);
  assert.strictEqual(d.got.wear[0], id + ',{"health":60}');
  const e = await player();
  await long(() => e.got.wear.length);
  assert.ok(!d.got.cars.has(id), 'no copy left in the town');
  assert.strictEqual(await ask(d, id), 0, 'and no second one to take');
});

/* one city, its messages, and a walker to put where a check wants him */
function town() {
  let now = 0;
  const game = rules.load(read);
  const world = require('../lan-host/dedicated/world.js').create(game, () => now);
  const said = [], session = { players: new Map(), send: (p, type, d) => said.push([p.id, type, d]),
    broadcast: (type, d) => said.push([0, type, d]) };
  const at = poi => game.data.placements.find(p => p.poi === poi);
  return { game, world, session, bank: at('bank'), shop: at('shop'),
    pass: ms => { now += ms; }, heard: () => JSON.parse(JSON.stringify(said.splice(0))) };
}

test('the till is held up by one who aims, from inside the shop', () => {
  const { world, session, shop, heard } = town();
  const till = (at, aim) => world.actions.heist(session, { id: 7 }, [6, aim], at);
  const [tx, tz] = places.TILL;
  till(places.out(shop, tx, tz), 0);                   /* no gun on them */
  till(places.out(shop, tx - 3.2, tz), 1);             /* through the wall */
  till(places.out(shop, tx + 3.5, tz), 1);             /* too far */
  assert.deepStrictEqual(heard(), []);
  till(places.out(shop, tx + 2, tz), 1);
  assert.deepStrictEqual(heard(), [[0, 'heist', [6, 7]]]);
});

test('the vault opens only to a drill started, kept up and finished', () => {
  const { world, session, bank, pass, heard } = town();
  const p = { id: 7 }, door = places.out(bank, ...places.DOOR);
  const off = places.out(bank, places.DOOR[0] + 2.6, places.DOOR[1]);
  const take = (n, at, start = 0) => world.actions.heist(session, p, [n, start], at);
  const drill = (ms, at) => { world.watch(new Map([[7, at]])); pass(ms); };
  take(3, places.out(bank, ...places.BANK[3]));        /* behind a shut door */
  drill(20000, door);
  take(7, door);                                       /* standing there is no start */
  take(7, bank, 1);                                    /* nor is one from afar */
  drill(9000, door);
  take(7, door);
  take(7, door, 1);
  drill(8000, door);
  take(7, door);                                       /* early */
  drill(0, off);                                       /* walked off */
  drill(9000, door);
  take(7, door);
  assert.deepStrictEqual(heard(), []);
  take(7, door, 1);
  drill(9000, door);
  take(7, door);
  take(3, places.out(bank, ...places.BANK[3]));
  assert.deepStrictEqual(heard().map(m => m[2]), [[7, 7], [3, 7]]);
});

/* the first test in the file to await the blue house survey, which runs the
   town in real time; the later ones reuse what it surveyed */
test('a door opens only to one at it, on its floor', { timeout: 120000 }, async () => {
  const { world, session, heard } = town();
  const home = await blueHouse();
  world.surveyed(home);
  const leaf = (level, index, at) => world.actions.leaf(session, { id: 5 }, [BLUE, level, index, 100], at);
  const front = far => inside(home, home.front.x, home.front.z + far);
  leaf(0, -1, front(3));
  leaf(0, -1, inside(home, home.front.x, home.front.z, 3.2));     /* from upstairs */
  leaf(1, -1, inside(home, home.front.x, home.front.z, home.floors[1].y));
  leaf(0, 31, front(0));                                          /* no such leaf */
  const [x, z] = home.floors[0].doors[0][0];
  const upper = home.floors[1].y;
  leaf(0, 0, inside(home, x + 4, z));
  leaf(0, 0, inside(home, x, z, upper));
  leaf(1, 0, inside(home, ...home.floors[1].doors[0][0].slice(0, 2)));
  assert.deepStrictEqual(heard(), []);
  leaf(0, -1, front(1.4));
  leaf(0, 0, inside(home, x, z));
  leaf(1, 0, inside(home, ...home.floors[1].doors[0][0].slice(0, 2), upper));
  assert.strictEqual(heard().length, 3);
});

test('a valuable goes only to one beside it, in its room and on its floor', async () => {
  const { world, session, heard } = town();
  const home = await blueHouse();
  world.surveyed(home);
  const take = (level, i, at) => world.actions.claim(session, { id: 5 },
    [level ? BLUE + '/' + level : BLUE, i], at);
  const room = (floor, p) => floor.rooms.findIndex(r => p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1);
  for (const level of [0, 1]) {
    const floor = home.floors[level], v = floor.valuables[0];
    const here = inside(home, v.x, v.z, floor.y);
    take(level, 0, inside(home, v.x + 19, v.z, floor.y));
    take(level, 0, inside(home, v.x, v.z, home.floors[1 - level].y));
    take(level, 99, here);
    const r = floor.rooms[room(floor, v)];
    /* just over the nearest wall */
    const [wx, wz] = [[r.x0 - 0.05, v.z], [r.x1 + 0.05, v.z], [v.x, r.z0 - 0.05], [v.x, r.z1 + 0.05]]
      .sort((a, b) => Math.hypot(a[0] - v.x, a[1] - v.z) - Math.hypot(b[0] - v.x, b[1] - v.z))[0];
    take(level, 0, inside(home, wx, wz, floor.y));
    assert.deepStrictEqual(heard(), []);
    take(level, 0, here);
    assert.strictEqual(heard().length, 2);
  }
});

test('a pickup is given within its own reach, a stand or gun at its height', () => {
  const { game, world, session, heard } = town();
  const pistol = game.data.tuning.weapons.pistol;
  const ask = (kind, i, at) => world.actions.pickup(session, { id: 5 }, [kind, i], at);
  const ammo = pistol.pickups[0], first = pistol.pickups.length;
  const start = game.data.pois.start, way = start.headingVector;
  const len = Math.hypot(way.x, way.z), fx = way.x / len, fz = way.z / len;
  const stand = { x: start.x - fz * 6 + fx * 3, z: start.z + fx * 6 + fz * 3 };
  const gun = { x: places.GUNS[0][0], z: places.GUNS[0][1] };
  const by = (p, far, y = 0) => ({ x: p.x + far, y, z: p.z });
  ask(0, 0, by(ammo, 5));
  ask(0, first, by(stand, 2.2));
  ask(0, first, by(stand, 0, 3));
  ask(0, first, by(stand, 0, -3));
  ask(0, 99, by(stand, 0));
  ask(1, 0, by(gun, 2.2));
  ask(1, 0, by(gun, 0, 3));
  assert.deepStrictEqual(heard(), []);
  ask(0, 0, by(ammo, 4));
  ask(0, first, by(stand, 1.2, 0.3));
  ask(1, 0, by(gun, 1.2));
  assert.strictEqual(heard().filter(m => m[1] === 'pickup').length, 3);
});

test('an alarm heard of while it rings is heard ringing', () => {
  const calls = [], home = { id: 'h', shell: { position: { x: 0, z: 0 } } };
  const window = { RC: { homes: { list: [home], active: null },
    player: { state: { pos: { x: 3, y: 0, z: 4 } }, touch: () => false },
    synth: { houseAlarm: away => { calls.push(away); return { stop() {}, setDistance() {} }; } } },
    addEventListener() {} };
  vm.runInNewContext(source('js/burglary.js'), Object.assign(window, { window, RC: window.RC,
    document: { body: { classList: { contains: () => false } } } }));
  window.RC.burglary.remote('h', 30);
  window.RC.burglary.update(1);
  window.RC.burglary.update(1);
  assert.deepStrictEqual(calls, [5]);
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
  a.lan.send('farmdoor', [BARN, 1, 1]);
  await until(() => b.doors.length === 1);
  const c = await friend();
  await until(() => c.doors.length === 1);
  assert.deepStrictEqual([b.doors[0], c.doors[0]], [[BARN, 1, 1], [BARN, 1, 1]]);
  c.lan.send('again', 1);
  await until(() => c.doors.length === 2);

  a.lan.send('farmdoor', [BARN, 1, 0]);
  await until(() => b.doors.length === 2);
  const d = await friend();
  await pause(100);
  assert.deepStrictEqual(d.doors, []);
});

test('the warhead reaches each building as its front does, also when two go off', () => {
  let now = 0;
  const game = rules.load(read);
  const city = require('../lan-host/dedicated/city.js').create(game, () => now);
  const session = { players: new Map(), send() {}, broadcast() {} };
  const pass = s => { now += s * 1000; city.tick(session, []); };
  const cradle = { x: -440, y: 0, z: 419, h: 0 };
  const plant = (seat, at) => {
    city.bunker(session, { id: seat }, ['take', 0], cradle);
    city.bunker(session, { id: seat }, ['press'], at);
    now += 1000;
    city.bunker(session, { id: seat }, ['arm'], at);
  };
  plant(2, { x: HOUSE_AT.x, y: 0, z: HOUSE_AT.z, h: 0 });
  pass(30);
  const waves = () => city.log.filter(e => e[0] === 'wave').map(e => e[1]);
  assert.strictEqual(waves()[0][3], HOUSE, 'the nearest in the flash');
  const early = waves().length;
  pass(5);
  assert.ok(waves().length > early, 'more as the front runs on');
  pass(100);
  const first = waves().map(d => d.join());
  assert.strictEqual(new Set(first).size, first.length, 'each building once');
  /* the next one off the cradle, set down on the same spot */
  pass(200);
  plant(3, { x: HOUSE_AT.x, y: 0, z: HOUSE_AT.z, h: 0 });
  const before = city.log.length;
  pass(30);
  pass(100);
  const second = city.log.slice(before).filter(e => e[0] === 'wave').map(e => e[1].join());
  assert.deepStrictEqual(second.sort(), first.sort(), 'and all of them again for the second');
  const catalogue = game.buildingRegistry.catalogue();
  assert.ok(waves().every(([x, , z, id]) => Math.hypot(catalogue.get(id).x - x, catalogue.get(id).z - z) < 520 + 40));
});

test('the warhead and an unseen blast reach a shed nobody has struck, once the town has told of it', () => {
  let now = 0;
  const game = rules.load(read);
  const city = require('../lan-host/dedicated/city.js').create(game, () => now);
  const session = { players: new Map(), send() {}, broadcast() {} };
  const lot = game.cityLots.parcels[0].bounds;
  const at = (x, z) => [game.buildingRegistry.id(x, z), { x, z, half: 4 }];
  const garage = at(lot.x0 + 1, lot.z0 + 1), far = at(lot.x0 + 2000, lot.z0);
  city.built([garage, far]);
  city.blow({ id: 2 }, ['blast', [lot.x0 + 1, 1, lot.z0 + 1, 12, 500000]]);
  assert.strictEqual(city.log.length, 1);
  const cradle = { x: -440, y: 0, z: 419, h: 0 }, spot = { x: lot.x0, y: 0, z: lot.z0, h: 0 };
  city.bunker(session, { id: 2 }, ['take', 0], cradle);
  city.bunker(session, { id: 2 }, ['press'], spot);
  now += 1000;
  city.bunker(session, { id: 2 }, ['arm'], spot);
  for (let i = 0; i < 2; i++) {
    now += 60000;
    city.tick(session, []);
  }
  const waves = city.log.filter(e => e[0] === 'wave').map(e => e[1][3]);
  assert.strictEqual(waves.filter(id => id === garage[0]).length, 1, 'the front gets to it, once');
  assert.ok(!waves.includes(far[0]), 'not to one out of reach');
});

test('the town tells of its sheds and garages as soon as it is built', async () => {
  await blueHouse();
  assert.ok(surveys.outbuildings.length > 0);
  assert.ok(surveys.outbuildings.every(([id, b]) => Number.isSafeInteger(id) && b.half > 0));
});

test('a blow the city passes on names only what is in sight of it', () => {
  const asked = [], heard = [];
  const city = require('../lan-host/dedicated/city.js').create(GAME, () => 0,
    (at, radius, done) => asked.push({ at, radius, done }));
  city.blow({ id: 2 }, ['blast', [HOUSE_AT.x, 1, HOUSE_AT.z, 20, 1000], BESIDE.id]);
  assert.strictEqual(city.log.length, 0, 'the town is asked first');
  asked[0].done([HOUSE, BESIDE.id]);
  city.tick({ players: new Map([[3, { id: 3 }]]), send: (p, type, d) => heard.push(d), broadcast() {} }, []);
  assert.deepStrictEqual(heard[0].slice(2), ['blast', [HOUSE_AT.x, 1, HOUSE_AT.z, 20, 1000], [HOUSE]],
    'not the one the jet flew into');
});

test('the city passes on a blow on a shed, which is in no list, and mends it', () => {
  let now = 0;
  const city = require('../lan-host/dedicated/city.js').create(GAME, () => now);
  const lot = GAME.cityLots.parcels[0].bounds;
  const shed = GAME.buildingRegistry.id(lot.x0 + 1, lot.z0 + 1);
  assert.ok(!GAME.buildingRegistry.catalogue().has(shed));
  city.blow({ id: 2 }, ['breach', [shed, 1, 0, 1, 0, 0, 0, 0, 1, 5, 0]]);
  assert.deepStrictEqual(city.log.map(e => e[0]), ['breach']);
  city.blow({ id: 2 }, ['breach', [GAME.buildingRegistry.id(2000, 2000), 1, 0, 1, 0, 0, 0, 0, 1, 5, 0]]);
  assert.strictEqual(city.log.length, 1, 'but not one where nothing is built');
  now = 400000;
  city.tick({ players: new Map(), send() {}, broadcast() {} }, []);
  assert.deepStrictEqual(city.log.map(e => e[0]), ['skip', 'restore']);
  assert.ok(!GAME.buildingRegistry.catalogue().has(shed), 'the game\'s own list is left alone');
});

test('a browser may break the bunker, and the city passes it on', () => {
  const city = require('../lan-host/dedicated/city.js').create(GAME, () => 0);
  city.blow({ id: 2 }, ['bunker', [-440, 1, 430, 12, 900000]]);
  assert.deepStrictEqual(city.log.map(e => e[0]), ['bunker']);
});
