import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { settle } from './split.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4180;
const HOST = '127.0.0.1';

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function sendError(res, status, message) {
  send(res, status, { error: message });
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/') {
    try {
      const html = await readFile(join(ROOT, 'index.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch {
      sendError(res, 500, 'index.html not found');
    }
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/settle') {
    let body;
    try {
      body = await readBody(req);
    } catch {
      sendError(res, 400, 'Could not read request body');
      return;
    }

    let data;
    try {
      data = JSON.parse(body);
    } catch {
      sendError(res, 400, 'Invalid JSON');
      return;
    }

    if (!data || typeof data !== 'object' || !Array.isArray(data.expenses)) {
      sendError(res, 400, 'Expected { expenses: [...] }');
      return;
    }

    try {
      const payments = settle(data.expenses);
      send(res, 200, { payments });
    } catch (err) {
      sendError(res, 400, err.message || 'Invalid expenses');
    }
    return;
  }

  sendError(res, 404, 'Not found');
});

server.listen(PORT, HOST, () => {
  console.log(`Fair Share listening on http://${HOST}:${PORT}`);
});
