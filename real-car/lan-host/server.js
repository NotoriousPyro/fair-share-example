/* Serves the game and its lobby to the local network, and to nobody else. */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const lobbies = require('./lobby.js');

/* what the game needs to run, and nothing else of the folder */
const RUNTIME = /^(index\.html|(css|js|assets)\/[\w./-]+\.(js|css|png|jpg|webp|svg|json|woff2?|mp3|ogg|glb|bin))$/;
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp',
  svg: 'image/svg+xml', json: 'application/json', woff: 'font/woff', woff2: 'font/woff2',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', glb: 'model/gltf-binary', bin: 'application/octet-stream' };
const BODY = 20000;           /* bytes of one lobby message */

/* 10/8, 172.16/12, 192.168/16, link-local and this machine */
function local(address) {
  const a = String(address).replace(/^::ffff:/, '');
  if (!net.isIPv4(a)) return a === '::1';
  const [x, y] = a.split('.').map(Number);
  return x === 10 || x === 127 || x === 192 && y === 168 || x === 172 && y >= 16 && y <= 31 ||
    x === 169 && y === 254;
}

function fromFolder(root) {
  return name => {
    const file = path.join(root, name);
    try { return fs.statSync(file).isFile() ? fs.readFileSync(file) : null; }
    catch { return null; }
  };
}

/* read(name) -> Buffer or null; hosts() -> the Host headers that are ours;
   neighbours() -> other hosts found on the network */
function create({ read, hosts, neighbours = () => [], lobby = lobbies.create(), city = () => null }) {
  function send(response, status, type, body) {
    response.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    response.end(body);
  }
  const json = (response, value, status = 200) =>
    send(response, status, 'application/json', JSON.stringify(value));

  /* a page elsewhere must not reach in under another name */
  const ours = request => local(request.socket.remoteAddress) &&
    hosts().includes(String(request.headers.host).toLowerCase());

  const server = http.createServer((request, response) => {
    if (!ours(request)) {
      return send(response, 403, 'text/plain', 'Only for this local network');
    }
    let name;
    try { name = decodeURIComponent(request.url.split('?')[0]).slice(1) || 'index.html'; }
    catch { return send(response, 400, 'text/plain', 'Bad address'); }

    if (name.startsWith('lobby/')) {
      const origin = request.headers.origin;
      if (request.method !== 'POST' || origin && origin !== 'http://' + request.headers.host ||
          !String(request.headers['content-type']).startsWith('application/json')) {
        return send(response, 403, 'text/plain', 'Not allowed');
      }
      let text = '';
      request.on('data', chunk => {
        text += chunk;
        if (text.length > BODY) request.destroy();
      });
      request.on('end', () => {
        let body;
        try { body = JSON.parse(text || '{}'); } catch { return json(response, { error: 'Bad message' }, 400); }
        const action = name.slice(6);
        const result = lobby.run(action, body);
        if (!result) return json(response, { error: 'Unknown' }, 404);
        if (action === 'list') {
          result.others = neighbours();
          if (city()) result.city = city().info();
        }
        json(response, result);
      });
      return;
    }

    const data = RUNTIME.test(name) && !name.includes('..') ? read(name) : null;
    if (!data) return send(response, 404, 'text/plain', 'Not found');
    send(response, 200, TYPES[name.split('.').pop()], data);
  });

  /* the dedicated city, for pages that came from here */
  server.on('upgrade', (request, socket) => {
    socket.on('error', () => socket.destroy());
    if (!city() || request.url !== '/city' || !ours(request) ||
        request.headers.origin !== 'http://' + request.headers.host) {
      return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    }
    city().accept(request, socket);
  });
  return server;
}

module.exports = { create, fromFolder, local, RUNTIME };
