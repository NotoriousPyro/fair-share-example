'use strict';
/* Fighting in a city the host program runs (lan-host/dedicated/combat.js):
 * the town's thread judges shots, fists and explosions by the game's own
 * rules, and players beyond seat four are told like anybody. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const web = require('../lan-host/server.js');
const dedicated = require('../lan-host/dedicated/index.js');

const read = web.fromFolder(path.join(__dirname, '..'));
const pause = ms => new Promise(done => setTimeout(done, ms));
async function until(check, ms = 60000) {
  for (let i = 0; i < ms / 20; i++) { if (check()) return; await pause(20); }
  assert.fail('waited in vain for ' + check);
}

/* What a browser host judges with, measured headlessly from the same files
 * the game loads — index.html order, under the same shell the town thread
 * gives them (lan-host/dedicated/population.js) — so the numbers are the
 * town's own: the reach of the figure every LAN player is drawn as
 * (js/lan/world.js figure(), measured by js/models/fight-poses.js), and the
 * sizes of the copies js/lan/vehicles.js make() draws for a motorbike and a
 * firetruck. A town with no host player must measure these, not guess them. */
function measure() {
  /* anything asked of it is there, does nothing and counts as nought */
  function nothing() {
    const kept = {};
    return new Proxy(function () {}, {
      get(t, key) {
        if (key === Symbol.toPrimitive) return () => 0;
        if (key === Symbol.iterator) return function* () {};
        if (key === 'then') return undefined;
        if (key === 'length') return key in kept ? kept[key] : 0;
        if (!(key in kept)) kept[key] = key === 'data' ? new Uint8ClampedArray(65536) : nothing();
        return kept[key];
      },
      set(t, key, value) { kept[key] = value; return true; },
      apply: () => nothing(),
      construct: () => nothing(),
    });
  }
  const context = {
    console: { log() {}, info() {}, debug() {}, warn() {}, error() {} },
    performance: { now: () => Date.now() },
    document: nothing(), screen: nothing(),
    module: undefined, exports: undefined, define: undefined,
    navigator: { userAgent: 'server', maxTouchPoints: 0 },
    location: { search: '', href: '', hash: '', protocol: 'file:' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    fetch: () => new Promise(() => {}), Image: function () { return nothing(); },
    Audio: function () { return nothing(); },
    innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
    atob: s => Buffer.from(s, 'base64').toString('binary'),
  };
  context.window = context.self = context;
  vm.createContext(context);
  const game = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(game, 'index.html'), 'utf8');
  const NOT = /^js\/(loading|first-draw|app|intro|credits|lan\/qr)\.js$/;
  const names = [...html.matchAll(/(?:data-src|src)="([^"]+)"/g)]
    .map(m => m[1]).filter(n => n.startsWith('js/') && !NOT.test(n));
  for (const name of names) {
    vm.runInContext(fs.readFileSync(path.join(game, name), 'utf8'), context, { filename: name });
    if (name === 'js/textures.js') context.RC.textures = nothing();
  }
  const { RC, THREE } = context;
  let src = null;
  RC.models.characters.driver().traverse(o => { if (o.isMesh && !src) src = o; });
  const made = RC.models.characters.skin(src, 'driver');
  const root = new THREE.Group();
  root.add(made.pivot);
  root.scale.setScalar(1.68 / made.size.height);
  root.updateMatrixWorld(true);
  return {
    reach: RC.fightPoses.make(made.rig, root).reach,
    bike: RC.models.motorbike.vehicle().userData.size,
    truck: RC.models.vehicles.firetruck().userData.size,
  };
}

test('the city judges shots, fists and blasts, and players above seat four see them', async t => {
  const city = dedicated.create({ read, name: 'Test town', capacity: 8, log: line => t.diagnostic(line) });
  let port;
  const server = web.create({ read, hosts: () => ['127.0.0.1:' + port], city: () => city });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  t.after(() => { city.stop(); server.close(); server.closeAllConnections(); });

  async function join() {
    const socket = new WebSocket('ws://127.0.0.1:' + port + '/city', { headers: { origin: 'http://127.0.0.1:' + port } });
    const heard = [];
    let id;
    socket.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') id = m.id;
      else if (['struck', 'wound', 'punched', 'bang', 'seen', 'died', 'dent'].includes(m.t)) heard.push([m.t, m.id, m.d]);
    };
    await new Promise(done => { socket.onopen = done; });
    socket.send(JSON.stringify({ t: 'hello' }));
    await until(() => id);
    return { id, heard, send: (t, d) => socket.send(JSON.stringify({ t, d })) };
  }

  const all = [];
  for (let i = 0; i < 6; i++) all.push(await join());
  const [watcher, , , , shooter, victim] = all;
  assert.deepStrictEqual([shooter.id, victim.id], [6, 7]);
  /* the two of them out in the open, three steps apart, the rest far off */
  const walkers = city.snapshot.walkers, start = walkers.get(shooter.id);
  const x = start.x, z = start.z;
  all.forEach((p, i) => Object.assign(walkers.get(p.id), { x: x + 40 + i * 3, z, m: 1 }));
  const at = Object.assign(walkers.get(shooter.id), { x, z, h: -Math.PI / 2 });   /* facing +x */
  Object.assign(walkers.get(victim.id), { x: x + 0.8, z, h: Math.PI / 2 });

  const cm = v => Math.round(v * 100);
  const gun = [0, cm(x), cm(at.y) + 130, cm(z), 1000, 0, 0, 0];
  const got = (player, type) => player.heard.find(m => m[0] === type);
  /* the town takes a while to stand up: pull until somebody is hit */
  const firing = setInterval(() => shooter.send('gun', gun), 500);
  t.after(() => clearInterval(firing));
  await until(() => got(victim, 'struck'));
  clearInterval(firing);
  await until(() => got(watcher, 'bang'));
  assert.strictEqual(got(watcher, 'bang')[2][0], shooter.id);
  assert.ok(!got(watcher, 'struck'), 'only the one hit is wounded');

  /* a face-to-face punch */
  shooter.send('fist', 0);
  await until(() => got(victim, 'punched') && got(watcher, 'punched'));
  assert.deepStrictEqual(got(watcher, 'punched')[2].slice(0, 2), [victim.id, shooter.id]);

  /* a grenade at the victim's feet */
  shooter.send('bomb', [0, Math.round((x + 2) * 10), Math.round(at.y * 10) + 5, Math.round(z * 10), shooter.id]);
  await until(() => got(victim, 'wound') && got(watcher, 'seen'));
  assert.strictEqual(got(watcher, 'seen')[2][4], shooter.id, 'under the thrower\u2019s own seat');

  /* a car somebody sits in is the driver's to break */
  const driver = all[3];
  driver.send('car', [1, 0, cm(x), 0, cm(z + 20), 0, 1, 7, cm(x), cm(z + 20), 0, 0, 0]);
  await until(() => city.vehicles.driving(driver.id));
  const south = [0, cm(x), cm(at.y) + 100, cm(z), 0, 0, 1000, 0];
  const at2 = setInterval(() => shooter.send('gun', south), 500);
  t.after(() => clearInterval(at2));
  await until(() => got(driver, 'dent'));
  clearInterval(at2);

  /* killed at the wheel, they start again across town, as the watchers see */
  const context = vm.createContext({ window: {} });
  vm.runInContext('window.RC = {};' + read('js/data/pois.js'), context);
  const spot = context.window.RC.data.pois.respawns
    .find(s => Math.hypot(s.x - x, s.z - z) > 500);
  driver.send('died', 1);
  await until(() => got(watcher, 'died'));
  driver.send('respawn', [cm(spot.x), cm(spot.z)]);
  driver.send('car', [1, 0, cm(spot.x), 0, cm(spot.z), 0, 1, 7, cm(spot.x), cm(spot.z), 0, 0, 0]);
  const car = () => city.vehicles.driven().find(c => c[0] === driver.id);
  await until(() => Math.hypot(car()[1] - spot.x, car()[3] - spot.z) < 1);
  watcher.heard.length = 0;

  victim.send('died', 1);
  await until(() => got(watcher, 'died'));
  assert.deepStrictEqual(got(watcher, 'died'), ['died', victim.id, 1]);
});

test('the warhead takes the town\u2019s own people and cars at once', async t => {
  const real = Date.now;
  let ahead = 0;
  t.mock.method(Date, 'now', () => real() + ahead);
  const city = dedicated.create({ read, name: 'Test town', capacity: 2, log: line => t.diagnostic(line) });
  let port;
  const server = web.create({ read, hosts: () => ['127.0.0.1:' + port], city: () => city });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  t.after(() => { city.stop(); server.close(); server.closeAllConnections(); });

  const socket = new WebSocket('ws://127.0.0.1:' + port + '/city', { headers: { origin: 'http://127.0.0.1:' + port } });
  const people = new Map(), cars = new Map();   /* id -> its last row */
  let id, sent = false;
  socket.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 'welcome') id = m.id;
    if (m.t === 'op' && m.d[2] === 'warhead') sent = true;
    if (m.t !== 'town') return;
    const list = [cars, null, people][m.d[4]];     /* the kinds of row, as population.js */
    if (list) m.d[5].forEach(row => list.set(row[0], row));
  };
  await new Promise(done => { socket.onopen = done; });
  const say = (t, d) => socket.send(JSON.stringify({ t, d }));
  say('hello');
  await until(() => id && cars.size && people.size);

  /* take the warhead at the bunker's cradle and carry it back to where the
     town has its people, then arm it there */
  const walker = city.snapshot.walkers.get(id), { x, z } = walker;
  const near = (px, pz) => Math.hypot(px / 10 - x, pz / 10 - z) < 140;
  const close = () => [...cars.values()].filter(c => near(c[3], c[4]));
  await until(() => close().length);
  Object.assign(walker, { x: -440, z: 419 });
  say('bunker', ['take', 0]);
  say('bunker', ['press']);
  await pause(100);
  Object.assign(walker, { x, z });
  ahead += 1000;
  say('bunker', ['arm']);
  await pause(1000);
  ahead += 31000;
  await until(() => sent);
  cars.clear();
  people.clear();
  await pause(1500);
  const standing = [...people.values()].filter(p => near(p[2], p[3]) && !(p[5] & 1));
  const whole = close().filter(c => !(c[6] & 2));
  assert.ok(close().length, 'the wrecks are shown');
  assert.deepStrictEqual([standing.length, whole.length], [0, 0]);
});

test('the city fells a bunker guard once, and a late arrival sees him lie', async t => {
  const city = dedicated.create({ read, name: 'Test town', capacity: 4, log: line => t.diagnostic(line) });
  let port;
  const server = web.create({ read, hosts: () => ['127.0.0.1:' + port], city: () => city });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  t.after(() => { city.stop(); server.close(); server.closeAllConnections(); });

  async function join() {
    const socket = new WebSocket('ws://127.0.0.1:' + port + '/city', { headers: { origin: 'http://127.0.0.1:' + port } });
    const falls = [], wounds = [];
    let id;
    socket.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') id = m.id;
      if (m.t === 'fall') falls.push(m.d);
      if (m.t === 'wounds' && m.d[0] === 2) wounds.push(m.d);
    };
    await new Promise(done => { socket.onopen = done; });
    socket.send(JSON.stringify({ t: 'hello' }));
    await until(() => id);
    /* at the bunker */
    Object.assign(city.snapshot.walkers.get(id), { x: -440, z: 445, m: 1 });
    return { id, falls, wounds, send: (t, d) => socket.send(JSON.stringify({ t, d })) };
  }

  const shooter = await join(), friend = await join();
  const blows = p => p.falls.filter(d => d[0] === 1 && d[1] === 0);
  const posed = p => {
    const parts = p.falls.filter(d => d[0] === 1 && d[1] === 1);
    return parts.length && parts.length === parts[0][3];
  };
  /* guard 1, where the shooter sees him: a rifle bullet in the head */
  const shot = [1, 0, 0, 1000, 2000, 0, 0, 1000, -44000, 43000, 500];
  const firing = setInterval(() => shooter.send('guardhit', shot), 500);
  t.after(() => clearInterval(firing));
  await until(() => blows(friend).length && blows(shooter).length);
  clearInterval(firing);
  assert.deepStrictEqual(blows(friend)[0].slice(2, 5), [-44000, 43000, 500], 'where he was struck');
  await until(() => friend.wounds.length && posed(friend), 30000);
  assert.strictEqual(blows(friend).length, 1, 'he falls once');

  const late = await join();
  await until(() => blows(late).length && posed(late) && late.wounds.length);
});

test('shots and fists are judged by the cars and figures the browsers draw', async t => {
  const { reach, bike, truck } = measure();
  /* The ray offsets straddle each real copy and the one-size fallback the
     town used to judge every car with (a 1.9 x 4.6 m sedan): the side ray
     passes the motorbike's flank but would pass through a sedan's, and the
     truck ray enters the firetruck's flank beyond where a sedan's box ends.
     The fist distances straddle the measured reach plus half a body, which
     is what js/melee.js inReach allows. */
  const sideOffset = 0.6, truckOffset = 1.02;
  const dIn = reach.punch + 0.3 - 0.10, dOut = reach.punch + 0.3 + 0.08;
  const dKick = reach.kick + 0.3 + 0.08;
  assert.ok(bike.x / 2 < sideOffset, 'the side ray clears the motorbike: ' + bike.x);
  assert.ok(truck.x / 2 > truckOffset, 'the truck ray enters the firetruck: ' + truck.x);
  assert.ok(dIn < reach.punch + 0.3 && dOut > reach.punch + 0.3, 'the punch distances straddle the reach');
  assert.ok(dKick > reach.kick + 0.3, 'the kick distance is past the reach');

  const city = dedicated.create({ read, name: 'Test town', capacity: 8, log: line => t.diagnostic(line) });
  let port;
  const server = web.create({ read, hosts: () => ['127.0.0.1:' + port], city: () => city });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  t.after(() => { city.stop(); server.close(); server.closeAllConnections(); });

  async function join() {
    const socket = new WebSocket('ws://127.0.0.1:' + port + '/city', { headers: { origin: 'http://127.0.0.1:' + port } });
    const heard = [];
    let id;
    socket.onmessage = e => {
      const m = JSON.parse(e.data);
      if (m.t === 'welcome') id = m.id;
      else if (['struck', 'wound', 'punched', 'bang', 'seen', 'died', 'dent'].includes(m.t)) heard.push([m.t, m.id, m.d]);
    };
    await new Promise(done => { socket.onopen = done; });
    socket.send(JSON.stringify({ t: 'hello' }));
    await until(() => id);
    return { id, heard, send: (t, d) => socket.send(JSON.stringify({ t, d })) };
  }

  const all = [];
  for (let i = 0; i < 5; i++) all.push(await join());
  const [watcher, driverA, driverB, shooterA, shooterB] = all;
  const cm = v => Math.round(v * 100);
  const walkers = city.snapshot.walkers;
  const start = walkers.get(shooterA.id);
  const x0 = start.x, z0 = start.z;
  Object.assign(walkers.get(watcher.id), { x: x0 + 40, y: 0, z: z0 + 40, m: 1 });
  Object.assign(walkers.get(driverA.id), { x: x0 - 30, y: 0, z: z0 - 30, m: 0 });
  Object.assign(walkers.get(driverB.id), { x: x0 - 30, y: 0, z: z0 - 40, m: 0 });
  Object.assign(walkers.get(shooterA.id), { x: x0 + 0.3, y: 0, z: z0 + 16, m: 1 });
  Object.assign(walkers.get(shooterB.id), { x: x0 + truckOffset, y: 0, z: z0 + 12, m: 1 });

  /* a motorbike and a firetruck, each driven, out in the open along +z */
  driverA.send('car', [6, 0, cm(x0), 0, cm(z0 + 10), 0, 1, 7, cm(x0), cm(z0 + 10), 0, 0, 0]);
  driverB.send('car', [3, 0, cm(x0), 0, cm(z0 + 18), 0, 1, 8, cm(x0), cm(z0 + 18), 0, 0, 0]);
  const dents = p => p.heard.filter(m => m[0] === 'dent').length;
  const punched = p => p.heard.filter(m => m[0] === 'punched').length;
  const bangs = p => p.heard.filter(m => m[0] === 'bang');
  const gun = (from, dx, dz, reachM) => [0, cm(from.x), cm(from.y), cm(from.z),
    Math.round(dx * 1000), 0, Math.round(dz * 1000), Math.round(reachM * 100)];
  const bangAt = (p, from) => bangs(p).some(b => b[2][1] === Math.round(cm(from.x) / 10) &&
    b[2][3] === Math.round(cm(from.z) / 10));

  /* the town takes a while to stand up: fire into the bike until it dents */
  const control = { x: x0, y: 0.8, z: z0 + 16 };
  const firing = setInterval(() => shooterA.send('gun', gun(control, 0, -1, 5.5)), 500);
  t.after(() => clearInterval(firing));
  await until(() => dents(driverA) > 0);
  clearInterval(firing);
  await pause(1500);                   /* let in-flight shots land and the magazine refill */
  const before = dents(driverA);

  /* a shot past the bike's flank: through a sedan's box, past the real bike's */
  const side = { x: x0 + sideOffset, y: 0.8, z: z0 + 16 };
  shooterA.send('gun', gun(side, 0, -1, 5.5));
  await until(() => bangAt(watcher, side));
  await pause(150);
  assert.strictEqual(dents(driverA), before, 'a shot past the motorbike must not dent it');

  /* a shot into the firetruck's flank, beyond where a sedan's box ends */
  await pause(1500);
  const back = { x: x0 + truckOffset, y: 0.8, z: z0 + 12 };
  shooterB.send('gun', gun(back, 0, 1, 3.5));
  await until(() => bangAt(watcher, back));
  await pause(150);
  assert.ok(dents(driverB) > 0, 'a shot into the firetruck must dent it');

  /* fists: into the measured reach the blow lands, just past it, it does not,
     and both players see the same single hit */
  Object.assign(walkers.get(shooterA.id), { x: x0, y: 0, z: z0, h: -Math.PI / 2, m: 1 });
  Object.assign(walkers.get(watcher.id), { x: x0 + dIn, y: 0, z: z0, h: Math.PI / 2, m: 1 });
  await pause(300);
  shooterA.send('fist', 0);
  await until(() => punched(watcher) > 0);
  assert.deepStrictEqual(watcher.heard.find(m => m[0] === 'punched')[2].slice(0, 2),
    [watcher.id, shooterA.id]);
  await pause(500);
  Object.assign(walkers.get(watcher.id), { x: x0 + dOut, z: z0 });
  await pause(300);
  shooterA.send('fist', 0);
  await pause(1200);
  assert.strictEqual(punched(watcher), 1, 'a punch just past the reach must not land');
  await pause(400);
  Object.assign(walkers.get(watcher.id), { x: x0 + dKick, z: z0 });
  await pause(300);
  shooterA.send('fist', 1);
  await pause(1500);
  assert.strictEqual(punched(watcher), 1, 'a kick just past its reach must not land');
  assert.strictEqual(punched(shooterA), 1, 'both players see the same single hit');
});
