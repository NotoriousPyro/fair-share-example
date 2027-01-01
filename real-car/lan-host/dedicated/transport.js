/* Just enough of RFC 6455 for the game: short text messages both ways, on
 * the same address the page came from. No fragments, no binary, bounded.
 *
 * upgrade(request, socket) -> { send(text, droppable), close(), onmessage,
 *                               onclose } or null */
'use strict';
const crypto = require('node:crypto');

const MOST = 4096;            /* bytes of one message from a browser */
const BACKLOG = 262144;       /* bytes waiting: this one no longer listens */
const PER_SECOND = 200;
const PING = 5000, SILENT = 20000;

function frame(opcode, body) {
  const n = body.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) :
    n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]) : null;
  return head && Buffer.concat([head, body]);
}

function upgrade(request, socket) {
  const key = request.headers['sec-websocket-key'];
  if (String(request.headers.upgrade).toLowerCase() !== 'websocket' || !key ||
      request.headers['sec-websocket-version'] !== '13') return null;
  const accept = crypto.createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\n' +
    'Connection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);

  let buffer = Buffer.alloc(0), heard = Date.now(), since = 0, count = 0, gone = false;
  const link = { send, close, onmessage() {}, onclose() {} };
  const timer = setInterval(() => {
    if (Date.now() - heard > SILENT) return close();
    write(frame(9, Buffer.alloc(0)));
  }, PING);

  function write(data) { if (!gone && data) socket.write(data); }
  /* droppable: a position that the next one replaces */
  function send(text, droppable) {
    if (droppable && socket.writableLength > 8192) return;
    if (socket.writableLength > BACKLOG) return close();
    write(frame(1, Buffer.from(text)));
  }
  function close() {
    if (gone) return;
    write(frame(8, Buffer.alloc(0)));
    gone = true;
    clearInterval(timer);
    socket.end();
    setTimeout(() => socket.destroy(), 500).unref();
    link.onclose();
  }

  socket.on('data', chunk => {
    if (gone) return;
    buffer = Buffer.concat([buffer, chunk]);
    while (!gone && buffer.length >= 2) {
      const fin = buffer[0] & 0x80, opcode = buffer[0] & 15, masked = buffer[1] & 0x80;
      let length = buffer[1] & 127, at = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        at = 4;
      }
      if (!fin || buffer[0] & 0x70 || !masked || length === 127 || length > MOST) return close();
      if (buffer.length < at + 4 + length) return;
      const mask = buffer.subarray(at, at + 4);
      const body = Buffer.from(buffer.subarray(at + 4, at + 4 + length));
      for (let i = 0; i < body.length; i++) body[i] ^= mask[i & 3];
      buffer = buffer.subarray(at + 4 + length);
      heard = Date.now();
      if (Date.now() - since > 1000) { since = Date.now(); count = 0; }
      if (++count > PER_SECOND) return close();
      if (opcode === 1) link.onmessage(body.toString('utf8'));
      else if (opcode === 9) write(frame(10, body));
      else if (opcode !== 10) return close();
    }
  });
  socket.on('error', close);
  socket.on('close', close);
  return link;
}

module.exports = { upgrade, frame, MOST };
