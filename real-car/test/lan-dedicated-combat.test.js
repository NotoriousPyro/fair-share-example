'use strict';
/* Fighting in a city the host program runs (lan-host/dedicated/combat.js):
 * the town's thread judges shots, fists and explosions by the game's own
 * rules, and players beyond seat four are told like anybody. */
const test = require('node:test');
const assert = require('node:assert');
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
