'use strict';
/* What the operator of a dedicated city types, over real sockets. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { PassThrough } = require('node:stream');
const web = require('../lan-host/server.js');
const dedicated = require('../lan-host/dedicated/index.js');
const permissions = require('../lan-host/dedicated/permissions.js');
const ui = require('../lan-host/dedicated/console.js');
const loadScript = require('./helpers/load-script.js');

const root = path.join(__dirname, '..');
const read = web.fromFolder(root);
const source = name => fs.readFileSync(path.join(root, name), 'utf8');
async function until(check) {
  for (let i = 0; i < 200; i++) { if (check()) return; await new Promise(done => setTimeout(done, 10)); }
  assert.fail('waited in vain for ' + check);
}

async function host(t, password) {
  const city = dedicated.create({ read, name: 'Test town', capacity: 8, password });
  let port;
  const server = web.create({ read, hosts: () => ['127.0.0.1:' + port], city: () => city });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  t.after(() => { city.stop(); server.close(); server.closeAllConnections(); });
  let stopped = false;
  const type = line => ui.command(line, { city, where: () => 'here', stop: () => { stopped = true; city.stop(); } });

  /* a browser with the game's own session and cheats */
  function browser() {
    class Socket extends WebSocket {
      constructor(url) { super(url, { headers: { origin: 'http://127.0.0.1:' + port } }); }
    }
    const window = { RC: { weapons: { grantAll() {} } } };
    vm.createContext(Object.assign(window, { window, performance, WebSocket: Socket, crypto, setTimeout, clearTimeout }));
    for (const name of ['js/lan/motion.js', 'js/lan/session.js', 'js/cheats.js']) loadScript.run(source(name), window);
    const lan = window.RC.lan, seen = { ends: [], spawn: [], gone: [] };
    for (const name of ['here', 'names', 'spawn', 'spawngone']) lan.define(name, { valid: d => d });
    lan.on('end', why => seen.ends.push(why));
    lan.on('here', d => { seen.here = d; });
    lan.on('spawn', d => seen.spawn.push(d));
    lan.on('spawngone', d => seen.gone.push(d));
    return { lan, seen, cheats: window.RC.cheats, enter: word => lan.enter('ws://127.0.0.1:' + port + '/city', word) };
  }
  async function join(word) {
    const b = browser();
    b.enter(word);
    await until(() => b.lan.id && b.seen.here);
    return b;
  }
  return { city, type, browser, join, stopped: () => stopped };
}

test('only the player the operator names gets what a host has', async t => {
  const h = await host(t);
  const first = await h.join(), second = await h.join();
  second.lan.send('names', 'Ann');
  await until(() => /Ann/.test(h.type('players')));
  /* joining first, or saying so, gives nothing */
  assert.strictEqual(first.cheats.editable(), false);
  first.lan.send('cheats', [true, true, false]);
  first.lan.send('spawnput', ['tnt', 0, 0, 0]);
  first.lan.send('owner', true);

  assert.match(h.type('owner ann'), /Ann may now/);
  await until(() => second.lan.owner);
  assert.strictEqual(first.cheats.editable(), false);
  assert.strictEqual(second.cheats.editable(), true);
  second.cheats.set('invincible', true);
  await until(() => first.cheats.invincible);
  assert.strictEqual(first.cheats.infiniteAmmo, false);

  const at = second.seen.here;
  second.lan.send('spawnput', ['tnt', at.x, 0, at.z]);
  await until(() => first.seen.spawn.length);
  const n = first.seen.spawn[0][0];
  const late = await h.join();
  await until(() => late.seen.spawn.length && late.cheats.invincible);
  first.lan.send('spawntake', n);
  second.lan.send('spawntake', n);
  await until(() => late.seen.gone.length);
  await new Promise(done => setTimeout(done, 50));
  assert.strictEqual(late.seen.gone.length, 1, 'it goes once');
  assert.strictEqual(first.seen.spawn.length, 1, 'only the owner put one down');

  h.type('owner off');
  await until(() => !second.lan.owner);
  assert.strictEqual(second.cheats.editable(), false);
});

test('the operator shows players out, locks the door and stops', async t => {
  const h = await host(t, 'sesame');
  const without = h.browser(), a = await h.join('sesame');
  without.enter();
  await until(() => without.seen.ends.length);
  assert.strictEqual(without.seen.ends[0], 'Wrong password');
  assert.strictEqual(h.city.info().players, 1);

  h.type('password off');
  const b = await h.join();
  assert.match(h.type('players'), /2 of 8 players\n {2}2 {2}Player 2\n {2}3 {2}Player 3/);
  assert.match(h.type('kick 3'), /disconnected/);
  await until(() => b.seen.ends.length);
  assert.strictEqual(b.seen.ends[0], 'The server owner disconnected you');
  assert.match(h.type('kick nobody'), /Nobody here/);

  h.type('stop');
  await until(() => a.seen.ends.length);
  assert.deepStrictEqual([a.seen.ends[0], h.stopped()], ['The server was stopped', true]);
});

test('guessing at the password is slowed down', () => {
  let time = 0;
  const access = permissions.create('sesame', () => time);
  for (let i = 0; i < 5; i++) assert.strictEqual(access.refuse('no', 'a'), 'Wrong password');
  assert.match(access.refuse('sesame', 'a'), /Too many/);
  assert.strictEqual(access.refuse('sesame', 'b'), null);
  time = 61000;
  assert.strictEqual(access.refuse('sesame', 'a'), null);
});

test('an opened program asks what to run, and not what was typed already', async () => {
  const input = new PassThrough(), typed = ui.lines(input);
  input.end('2\nDen\n99\n12\n2\nsesame\n');
  const asked = [];
  const ask = question => { asked.push(question); return typed.next(); };
  const opts = { name: 'pc', capacity: 32, dedicated: false };
  const found = [{ name: 'eth0', address: '192.168.1.2' }, { name: 'eth1', address: '10.0.0.2' }];
  assert.deepStrictEqual(await ui.setup(opts, { found, given: [], ask, say() {} }),
    { name: 'Den', capacity: 12, dedicated: true, address: '10.0.0.2', password: 'sesame' });
  /* Enter, or no input at all, keeps the games hosted in browsers */
  assert.deepStrictEqual(await ui.setup(opts, { found, given: [], ask, say() {} }), opts);
});

test('anything but 1, 2 or Enter at the first question is asked again', async () => {
  const answers = ['9', 'two', '2', '', '', ''], said = [];
  const out = await require('../lan-host/dedicated/console.js').setup({ name: 'PC', capacity: 32 },
    { found: [], given: [], say: line => said.push(line), ask: async () => answers.shift() });
  assert.strictEqual(out.dedicated, true);
  assert.strictEqual(said.filter(line => line === 'Type 1 or 2.').length, 2);
});
