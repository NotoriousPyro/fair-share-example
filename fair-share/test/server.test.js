import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { settle } from '../split.js';

// The server starts listening on import and exports nothing, so these tests
// run it as a child process on its own port and close it afterwards.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4199;
const BASE = `http://127.0.0.1:${PORT}`;

let child;

before(async () => {
  child = spawn(process.execPath, [join(ROOT, 'server.js')], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const deadline = Date.now() + 5000;
  for (;;) {
    try {
      const res = await fetch(`${BASE}/`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    if (Date.now() > deadline) {
      throw new Error('server did not start in time');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
});

after(() => {
  child.kill();
});

function postSettle(body) {
  return fetch(`${BASE}/api/settle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
}

test('GET / serves index.html', async () => {
  const res = await fetch(`${BASE}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const expected = await readFile(join(ROOT, 'index.html'), 'utf8');
  assert.equal(await res.text(), expected);
});

test('POST /api/settle answers the payments that settle the expenses', async () => {
  const expenses = [
    { payer: 'A', amount: 5000, people: ['A', 'B', 'C', 'D'] },
    { payer: 'B', amount: 2500, people: ['B', 'C'] },
    { payer: 'C', amount: 1000, people: ['A', 'B', 'C'] },
  ];
  const res = await postSettle(JSON.stringify({ expenses }));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.deepEqual(data.payments, settle(expenses));
});

test('POST /api/settle with bad input gets status 400 with { error }', async (t) => {
  const cases = [
    ['invalid JSON', 'not json'],
    ['missing expenses', JSON.stringify({})],
    ['expenses is not a list', JSON.stringify({ expenses: 'no' })],
    ['wrong fields', JSON.stringify({ expenses: [{ payer: 'A', amount: -1, people: ['B'] }] })],
  ];
  for (const [name, body] of cases) {
    await t.test(name, async () => {
      const res = await postSettle(body);
      assert.equal(res.status, 400);
      const data = await res.json();
      assert.equal(typeof data.error, 'string');
    });
  }
});
