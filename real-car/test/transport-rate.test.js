/* node --test — the dedicated server counts what a browser says, not its
 * answers to the server's own pings. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const { EventEmitter } = require('node:events');
const transport = require('../lan-host/dedicated/transport.js');

/* a browser's frame: masked with zeroes */
function pong(number) {
  const body = Buffer.alloc(4);
  body.writeUInt32BE(number);
  return Buffer.concat([Buffer.from([0x8a, 0x84, 0, 0, 0, 0]), body]);
}

function join() {
  const socket = new EventEmitter();
  Object.assign(socket, { write() {}, setNoDelay() {}, end() {}, destroy() {}, writableLength: 0 });
  const link = transport.upgrade({ headers: { upgrade: 'websocket', 'sec-websocket-key': 'k',
    'sec-websocket-version': '13' } }, socket);
  let closed = false;
  link.onclose = () => { closed = true; };
  return { link, socket, closed: () => closed };
}

test('answers to pings are free, pongs nobody asked for are not', t => {
  const browser = join();
  t.after(() => browser.link.close());
  for (let n = 1; n <= 500; n++) {
    assert.ok(browser.link.send('x', true));
    browser.socket.emit('data', pong(n));
  }
  assert.strictEqual(browser.closed(), false);
  for (let n = 0; n < 300; n++) browser.socket.emit('data', pong(1));
  assert.strictEqual(browser.closed(), true);
});
