'use strict';
/* Vehicles of a city the host program runs (lan-host/dedicated/vehicles.js):
 * the browser's own adapter and rules over real sockets, seats above four. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const web = require('../lan-host/server.js');
const dedicated = require('../lan-host/dedicated/index.js');
const loadScript = require('./helpers/load-script.js');

const root = path.join(__dirname, '..');
const read = web.fromFolder(root);
const source = name => fs.readFileSync(path.join(root, name), 'utf8');
const pause = ms => new Promise(done => setTimeout(done, ms));
async function until(check) {
  for (let i = 0; i < 200; i++) { if (check()) return; await pause(10); }
  assert.fail('waited in vain for ' + check);
}

async function host(t) {
  const city = dedicated.create({ read, name: 'Test town', capacity: 8, town: false });
  let port;
  const server = web.create({ read, hosts: () => ['127.0.0.1:' + port], city: () => city });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  t.after(() => { city.stop(); server.close(); server.closeAllConnections(); });
  return { city, port, url: 'ws://127.0.0.1:' + port + '/city' };
}

/* a browser with the game's session and vehicle modules */
async function join(h) {
  class Socket extends WebSocket {
    constructor(url) { super(url, { headers: { origin: 'http://127.0.0.1:' + h.port } }); }
  }
  const window = { RC: { flight: { craft: null, crafts: () => [] } }, addEventListener() {} };
  vm.createContext(Object.assign(window, { window, performance, crypto, WebSocket: Socket, setTimeout, clearTimeout }));
  ['motion', 'session', 'tuning', 'vehicles', 'aircraft-state', 'aircraft', 'vehicle-respawn']
    .forEach(name => loadScript.run(source('js/lan/' + name + '.js'), window));
  const RC = window.RC, lan = RC.lan;
  const define = lan.define, checks = {};
  lan.define = (type, spec) => { checks[type] = spec; define(type, spec); };
  /* what the modules' own listeners would draw is not wanted: only the checks */
  const on = lan.on;
  lan.on = () => {};
  RC.lanVehicles.init();
  RC.lanAircraft.init();
  RC.lanRespawn.init();
  ['here', 'bikeat', 'ambulanceat', 'armour', 'tank'].forEach(t => lan.define(t, { valid: d => d }));
  let here = false;
  on('here', () => { here = true; });
  lan.enter(h.url);
  await until(() => lan.id && here);
  return { lan, checks };
}

/* [type, colour, x, y, z, heading, driven, net, foot x, foot z, 3 moving] */
const car = (x, z, driven, net = 0, type = 1) => [type, 0, x, 0, z, 0, driven, net, x + 150, z, 0, 0, 0];

test('a player above four gives a friend a lift, and their car stays when they go', async t => {
  const h = await host(t);
  const all = [];
  for (let i = 0; i < 5; i++) all.push(await join(h));
  const driver = all[4], friend = all[0], watcher = all[1];
  assert.strictEqual(driver.lan.id, 6);
  const me = h.city.snapshot.walkers.get(friend.lan.id);
  const x = Math.round(me.x * 100), z = Math.round(me.z * 100);
  const told = [];
  const send = h.city.session.broadcast;
  h.city.session.broadcast = (type, data, except) => {
    told.push([type, JSON.parse(JSON.stringify(data))]);
    send(type, data, except);
  };
  const last = type => told.filter(m => m[0] === type).map(m => m[1]).pop();

  const taken = [];
  h.city.population.taken = net => taken.push(net);
  driver.lan.send('car', car(x, z, 1, 7));
  await until(() => last('drive'));
  assert.deepStrictEqual(taken, [7], 'a car of the traffic is the town\u2019s no longer');
  assert.strictEqual(last('drive')[0], 6);
  assert.ok(friend.checks.drive.valid(last('drive')), 'a browser takes it from seat six');

  friend.lan.send('ride', [6, x, z]);
  await until(() => last('seats'));
  assert.deepStrictEqual(last('seats'), [[friend.lan.id, 6, 1]]);
  assert.ok(friend.checks.seats.valid(last('seats')));

  /* faster than any car: not believed */
  driver.lan.send('car', car(x + 40000, z, 1, 7));
  driver.lan.send('car', car(x + 100, z, 1, 7));
  await until(() => last('drive')[3] === x + 100);

  told.length = 0;
  driver.lan.leave();
  await until(() => last('drive'));
  const left = last('drive');
  assert.ok(left[0] >= 1000 && left[7] === 0, 'their car stands, under nobody');
  assert.ok(watcher.checks.drive.valid(left));
  assert.deepStrictEqual(last('seats'), []);

  const late = [];
  const one = h.city.session.send;
  h.city.session.send = (p, type, data) => { late.push([type, JSON.parse(JSON.stringify(data))]); one(p, type, data); };
  await join(h);
  assert.ok(late.some(m => m[0] === 'drive' && m[1][0] === left[0]), 'one who joins later sees it');
});

test('aircraft: one pilot each, and a late friend hears where it is', async t => {
  const h = await host(t);
  const a = await join(h), b = await join(h);
  const me = h.city.snapshot.walkers.get(a.lan.id);
  const x = Math.round(me.x * 100), z = Math.round(me.z * 100);
  const said = [];
  const all = h.city.session.broadcast, one = h.city.session.send;
  h.city.session.broadcast = (type, data, except) => { said.push([type, Array.from(data)]); all(type, data, except); };
  h.city.session.send = (p, type, data) => { said.push([type + ' to ' + p.id, Array.from(data)]); one(p, type, data); };
  a.lan.send('stands', [[x, 0, z, 0, 150, 0, 0]]);
  a.lan.send('airmove', [0, x, 0, z, 0, 0, 0, 0, 3]);
  await until(() => said.some(m => m[0] === 'air'));
  b.lan.send('airmove', [0, x, 0, z, 0, 0, 0, 0, 3]);
  await until(() => said.some(m => m[0] === 'airfix to ' + b.lan.id));
  said.length = 0;
  const c = await join(h);
  assert.deepStrictEqual(said.find(m => m[0] === 'air to ' + c.lan.id)[1].slice(0, 2), [a.lan.id, 0]);
});

test('a tank is passed on, and the motorbike is where it was left', async t => {
  const h = await host(t);
  const a = await join(h);
  const me = h.city.snapshot.walkers.get(a.lan.id);
  const x = Math.round(me.x * 100), z = Math.round(me.z * 100);
  const said = [];
  const all = h.city.session.broadcast, one = h.city.session.send;
  h.city.session.broadcast = (type, data, except) => { said.push([type, Array.from(data)]); all(type, data, except); };
  h.city.session.send = (p, type, data) => { said.push([type, Array.from(data)]); one(p, type, data); };
  a.lan.send('car', car(x, z, 1, 0, 6));
  a.lan.send('car', car(x, z, 0, 0, 6));
  a.lan.send('tank', [x, z, 0, 0, 0, 1]);
  a.lan.send('hurt', [100, 0, 0, 0, 0, 0, 0]);
  await until(() => said.some(m => m[0] === 'armour'));
  said.length = 0;
  await join(h);
  assert.deepStrictEqual(said.find(m => m[0] === 'bikeat')[1], [x, z, 0]);
  assert.deepStrictEqual(said.find(m => m[0] === 'armour')[1], [a.lan.id, 100, 0, 0, 0, 0, 0, 0]);
});

test('a borrowed car under way answers to the seat at its wheel', async t => {
  const h = await host(t);
  const owner = await join(h), borrower = await join(h);
  const told = [];
  const send = h.city.session.broadcast;
  h.city.session.broadcast = (type, data, except) => {
    told.push([type, JSON.parse(JSON.stringify(data))]); send(type, data, except); };
  const last = type => told.filter(m => m[0] === type).map(m => m[1]).pop();
  const me = h.city.snapshot.walkers.get(owner.lan.id);
  const x = Math.round(me.x * 100), z = Math.round(me.z * 100);
  owner.lan.send('car', car(x, z, 0, 7));        /* the owner parks a town car, net 7 */
  await until(() => last('drive'));
  borrower.lan.send('at', [x, z]);               /* the borrower stands beside it */
  borrower.lan.send('ride', [owner.lan.id, x, z]);
  await until(() => last('seats'));
  const key = last('drive')[0];
  assert.ok(key >= 1000000, 'the car row gets a number of its own: ' + key);
  assert.deepStrictEqual(last('seats'), [[borrower.lan.id, key, 0]], 'the wheel is his');
  borrower.lan.send('car', car(x + 100, z, 1, 7)); /* he drives it: reports answer to the car */
  await until(() => last('drive') && last('drive')[0] === key && last('drive')[7] === 1);
  const driven = h.city.vehicles.driven();
  assert.strictEqual(driven.length, 1, 'one car under way: ' + JSON.stringify(driven));
  assert.strictEqual(driven[0][0], borrower.lan.id,
    'the car under way answers to the seat at its wheel, not its row number');
  assert.strictEqual(driven[0][8], 7, 'with the town number of the car');
});
