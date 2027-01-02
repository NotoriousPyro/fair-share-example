'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const http = require('node:http');
const vm = require('node:vm');
const lobbies = require('../lan-host/lobby.js');
const web = require('../lan-host/server.js');
const mdns = require('../lan-host/mdns.js');
const host = require('../lan-host/host.js');
const pack = require('../lan-host/package.js');
const loadScript = require('./helpers/load-script.js');

test('a friend gets an invite only after the host lets them in', () => {
  let time = 0;
  const lobby = lobbies.create(() => time);
  const game = lobby.run('open', { name: 'Ann <b>' });
  assert.deepStrictEqual(lobby.run('list').games, [{ id: game.game, name: 'Ann b', players: 1 }]);
  const { ask } = lobby.run('ask', { game: game.game, name: 'Sam' });
  assert.strictEqual(lobby.run('status', { ask }).invite, undefined);
  assert.ok(lobby.run('answer', { game: game.game, key: 'wrong', ask, invite: 'x' }).error);
  assert.ok(lobby.run('reply', { ask, reply: 'early' }).error);
  assert.deepStrictEqual(lobby.run('beat', { ...game, players: 1 }).asks.map(a => a.name), ['Sam']);
  lobby.run('answer', { ...game, ask, invite: 'INVITE' });
  assert.deepStrictEqual(lobby.run('status', { ask }), { state: 'invited', invite: 'INVITE' });
  lobby.run('reply', { ask, reply: 'REPLY' });
  assert.strictEqual(lobby.run('beat', { ...game, players: 1 }).asks[0].reply, 'REPLY');
  time = 16000;                       /* the host's page has gone */
  assert.deepStrictEqual(lobby.run('list').games, []);
  assert.strictEqual(lobby.run('status', { ask }).state, 'gone');
  assert.strictEqual(lobby.run('constructor', {}), null);
});

test('the host program serves the game to its own address only, and nothing else', async t => {
  let port;
  const server = web.create({ read: name => Buffer.from(name), hosts: () => ['127.0.0.1:' + port] });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  t.after(() => server.close());
  const get = (path, { method = 'GET', headers, body } = {}) => new Promise((done, fail) => {
    http.request({ host: '127.0.0.1', port, path, method, headers }, response => {
      response.resume();
      done(response.statusCode);
    }).on('error', fail).end(body);
  });
  const type = { 'Content-Type': 'application/json' };
  assert.strictEqual(await get('/'), 200);
  assert.strictEqual(await get('/js/lan/local-lobby.js'), 200);
  for (const path of ['/lan-host/host.js', '/js/../lan-host/host.js', '/js/%2e%2e/%2e%2e/x.js', '/test/a.js']) {
    assert.strictEqual(await get(path), 404, path);
  }
  assert.strictEqual(await get('/', { headers: { Host: 'evil.example:' + port } }), 403);
  assert.strictEqual(await get('/lobby/list', { method: 'POST', headers: type, body: '{}' }), 200);
  assert.strictEqual(await get('/lobby/list', { method: 'POST', body: '{}' }), 403);
  assert.strictEqual(await get('/lobby/open', { method: 'POST', body: '{}',
    headers: { ...type, Origin: 'http://evil.example' } }), 403);
});

test('only private addresses are local, and the home network comes first', () => {
  for (const a of ['10.1.2.3', '172.16.0.1', '192.168.1.2', '::ffff:192.168.1.2']) assert.ok(web.local(a), a);
  for (const a of ['8.8.8.8', '172.32.0.1', '100.64.0.1', '2001:db8::1']) assert.ok(!web.local(a), a);
  const card = address => [{ family: 'IPv4', address, internal: false }];
  assert.deepStrictEqual(host.addresses({ docker0: card('172.17.0.1'), eth0: card('10.0.0.5'),
    wlan0: card('192.168.1.7'), wan: card('8.8.8.8') }).map(a => a.address),
  ['192.168.1.7', '10.0.0.5', '172.17.0.1']);
});

test('a name record survives the way over the network', () => {
  const read = mdns.parse(mdns.packet(0x8400, [], [mdns.record('realcar.local', 1, 120, Buffer.from([192, 168, 1, 7]))]));
  assert.strictEqual(read.records[0].name, 'realcar.local');
  assert.strictEqual(read.records[0].address, '192.168.1.7');
});

test('the packaged program holds the whole game in one script that parses', () => {
  const files = Object.keys(pack.assets());
  assert.ok(files.includes('index.html') && files.includes('js/lan/local-lobby.js'));
  assert.ok(files.every(name => /^(index\.html$|css\/|js\/|assets\/)/.test(name)));
  assert.ok(files.includes('assets/audio/road/loops.js'));
  new vm.Script(pack.bundle());
});

test('a redraw of the list leaves the typing where it was', () => {
  const vm = require('node:vm');
  const fs = require('node:fs');
  const field = () => ({ id: 'lan-name', value: 'Driver 12', selectionStart: 0, selectionEnd: 0,
    focus() { document.activeElement = this; },
    setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; } });
  let shown = field();
  const document = { activeElement: shown, getElementById: () => shown };
  const context = { document };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(require.resolve('../js/lan/local-lobby.js'), 'utf8'), context);
  Object.assign(shown, { value: 'Be', selectionStart: 2, selectionEnd: 2 });
  let drawn = false;
  context.RC.lanLocal.held(() => { drawn = true; shown = field(); document.activeElement = null; });
  assert.ok(drawn);
  assert.equal(document.activeElement, shown);
  assert.deepEqual([shown.value, shown.selectionStart], ['Be', 2]);
});

test('another host computer is listed under its whole name', () => {
  const name = mdns.instanceName('Den PC', '192.168.100.200', 8750);
  const read = mdns.parse(mdns.packet(0x8400, [], [mdns.record(name, 16, 120, Buffer.from([0]))]));
  assert.strictEqual(mdns.titleOf(read.records[0].name), 'Den PC');
});

test('a typed mistake is answered in one plain line', () => {
  for (const [args, said] of [[['--port', 'abc'], /--port needs a number/], [['--port', '70000'], /--port/],
    [['--name'], /--name needs a value/], [['--prot', '1'], /Unknown option --prot/]]) {
    assert.throws(() => host.options(args), said, args.join(' '));
  }
  assert.strictEqual(host.options(['--port', '9000', '--no-mdns']).port, 9000);
  assert.strictEqual(host.options([]).capacity, 32);
  assert.strictEqual(host.options(['--capacity', '48']).capacity, 48);
  assert.throws(() => host.options(['--capacity', '65']), /from 1 to 64/);
  const { execFileSync } = require('node:child_process');
  assert.throws(() => execFileSync(process.execPath, [require.resolve('../lan-host/host.js'), '--port', 'abc'],
    { stdio: 'pipe', timeout: 20000 }), error => String(error.stderr).trim().split('\n').length === 1);
});

test('the packaged game says which build it is', t => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-stamp-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const context = {};
  context.window = context;
  vm.runInNewContext(fs.readFileSync(pack.stamp(pack.assets(), folder)['js/build.js'], 'utf8'), context);
  assert.match(context.RC.build, /^[0-9a-f]{7,}$/);
});

test('friends who were turned away do not fill the waiting list', () => {
  const lobby = lobbies.create();
  const { game, key } = lobby.run('open', { name: 'Ann' });
  for (let i = 0; i < 12; i++) {
    const { ask } = lobby.run('ask', { game, name: 'Bo' });
    assert.ok(ask, 'request ' + (i + 1));
    lobby.run('answer', { game, key, ask, invite: '' });
    assert.strictEqual(lobby.run('status', { ask }).state, 'refused', 'still told');
  }
});
