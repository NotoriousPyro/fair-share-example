'use strict';
/* What the city sends: far players seldom, and nothing piles up for a reader
 * that falls behind. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const web = require('../lan-host/server.js');
const rules = require('../lan-host/dedicated/rules.js');
const snapshots = require('../lan-host/dedicated/snapshot.js');
const transport = require('../lan-host/dedicated/transport.js');

const game = rules.load(web.fromFolder(path.join(__dirname, '..')));

test('near players are in every picture, far ones in some, and none is lost when one is dropped', () => {
  const snapshot = snapshots.create(game), players = new Map();
  let taking = true;
  const got = [];
  [[2, 0], [3, 20], [4, 900]].forEach(([id, x]) => {
    const player = { id, g: id, link: { send(text) {
      if (id !== 2) return true;
      if (taking) got.push(JSON.parse(text).d.map(r => r[0]));
      return taking;
    } } };
    players.set(id, player);
    snapshot.add(player, { x, z: 0, h: 0 });
  });
  const tick = n => { for (let i = 0; i < n; i++) snapshot.tick({ players }); };
  tick(20);
  assert.deepStrictEqual(got[0], [2, 3, 4], 'everybody at once on joining');
  assert.strictEqual(got.filter(ids => ids.includes(3)).length, 20);
  assert.strictEqual(got.filter(ids => ids.includes(4)).length, 4, 'the far one: 4 a second');
  taking = false;
  tick(7);
  taking = true;
  got.length = 0;
  tick(1);
  assert.deepStrictEqual(got[0], [2, 3, 4], 'what was due while not taking comes first thing');
});

test('positions wait for the browser’s answer; events do not', t => {
  const socket = Object.assign(new EventEmitter(), {
    written: [], writableLength: 0, setNoDelay() {}, end() {}, destroy() {},
    write(data) { this.written.push(data); }
  });
  const link = transport.upgrade({ headers: { upgrade: 'websocket',
    'sec-websocket-key': 'x', 'sec-websocket-version': '13' } }, socket);
  t.after(() => link.close());
  const pings = () => socket.written.filter(d => Buffer.isBuffer(d) && d[0] === 0x89);
  let taken = 0;
  for (let i = 0; i < 40; i++) if (link.send('where', true)) taken++;
  assert.strictEqual(taken, transport.WINDOW, 'nothing answered, so no more');
  const before = socket.written.length;
  link.send('a door opened');
  assert.strictEqual(socket.written.length, before + 1);
  /* a browser answers the latest ping, with what it carried */
  const body = pings().pop().subarray(2), mask = Buffer.from([1, 2, 3, 4]);
  socket.emit('data', Buffer.concat([Buffer.from([0x8a, 0x80 | body.length]), mask,
    Buffer.from(body.map((b, i) => b ^ mask[i & 3]))]));
  assert.strictEqual(link.send('where', true), true);
});
