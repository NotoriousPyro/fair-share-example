/* node --test real-car/test/*.test.js — the game in a real browser: it
 * starts, the car drives, he gets out and walks, and nothing throws.
 * Needs Chrome or Chromium (or CHROME=/path/to/it); it is driven over its
 * own debugging protocol, so there is nothing to install. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const chrome = [process.env.CHROME, 'google-chrome', 'chromium', 'chromium-browser']
  .find(name => name && spawnSync(name, ['--version']).status === 0);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* how long each wait took, to see where a slow machine loses its time */
const took = [];
async function until(what, check, seconds) {
  const from = Date.now();
  /* seconds: on an ordinary machine. GitHub's can be three times as slow,
     and the test's own limit catches a game that hangs */
  const end = Date.now() + seconds * 3000;
  while (Date.now() < end) {
    const value = await check();
    if (value) { took.push(what + ' ' + Math.round((Date.now() - from) / 1000) + ' s'); return value; }
    await sleep(100);
  }
  throw new Error('gave up waiting for ' + what);
}

/* the browser and its helpers, gone before their folder is deleted */
async function quit(browser) {
  const gone = browser.exitCode !== null || browser.signalCode !== null ||
    new Promise(r => browser.once('exit', r));
  try { process.kill(-browser.pid, 'SIGKILL'); } catch (e) { browser.kill('SIGKILL'); }
  await gone;
}

/* one page of a headless browser: send(), run(expression), errors */
async function open(dir) {
  const browser = spawn(chrome, ['--headless=new', '--no-sandbox', '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    /* small: software draws every pixel, and on a slow machine that is most of the wait */
    '--window-size=160,120', '--remote-debugging-port=0',
    '--user-data-dir=' + dir, 'about:blank'], { stdio: 'ignore', detached: true });
  try {
    return await connect(browser, dir);
  } catch (e) {
    await quit(browser);   /* or the test run never ends */
    throw e;
  }
}

async function connect(browser, dir) {
  const port = await until('the browser', () => {
    try { return fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch (e) { return null; }
  }, 30);
  const target = await until('a page', async () =>
    (await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()).find(t => t.type === 'page'), 10);
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const waiting = new Map(), errors = [];
  let id = 0;
  socket.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id) { waiting.get(m.id)(m); waiting.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push((d.exception && d.exception.description) || d.text);
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(m.params.args.map(a => a.description || a.value).join(' '));
    }
  };
  function send(method, params) {
    return new Promise((resolve, reject) => {
      waiting.set(++id, m => m.error ? reject(new Error(m.error.message)) : resolve(m.result));
      socket.send(JSON.stringify({ id, method, params: params || {} }));
    });
  }
  async function run(expression) {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception.description);
    return r.result.value;
  }
  return { send, run, errors, close: () => { socket.close(); return quit(browser); } };
}

test('the game starts, drives and walks without an error',
  /* GitHub's machines draw it in software, some half as fast as others: the
     waits below say what is stuck, this limit is only for one that hangs */
  { timeout: 300000, skip: !chrome && !process.env.CI && 'no Chrome on this machine' }, async t => {
    assert.ok(chrome, 'Chrome is needed');
    /* at home: a Chromium from snap has a /tmp of its own */
    const dir = fs.mkdtempSync(path.join(os.homedir(), 'real-car-test-'));
    let page;
    t.after(async () => {
      t.diagnostic('waited: ' + took.join(', '));
      if (page) await page.close();
      /* a helper may still be writing: a folder left behind is no fault of the game */
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch (e) { t.diagnostic(e.message); }
    });
    page = await open(dir);
    const hold = (type, code) => page.send('Input.dispatchKeyEvent',
      { type, code, key: code.replace('Key', '').toLowerCase() });
    await page.send('Runtime.enable');
    await page.send('Page.enable');
    await page.send('Page.navigate',
      { url: pathToFileURL(path.join(__dirname, '../index.html')).href + '#quality=low' });
    await until('the menu', () => page.run("!!(window.RC && document.getElementById('btn-new'))"), 60);

    /* as somebody new: New game, past the intro and the controls card */
    await page.run("document.getElementById('btn-new').click()");
    await until('the game to start', () => page.run(`(() => {
      const skip = document.querySelector('.intro-skip');
      if (skip) skip.click();
      if (RC.app.getState() === 'intro') {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter' }));
      }
      const card = document.getElementById('controls-overlay');
      const open = card && card.style.display !== 'none';
      if (open) [...card.querySelectorAll('button')].find(b => b.textContent === 'Back').click();
      return RC.app.getState() === 'play' && !open;
    })()`), 90);

    const car = 'RC.car.state';
    const from = await page.run('({ x: ' + car + '.pos.x, z: ' + car + '.pos.z })');
    const gone = who => page.run('Math.hypot(' + who + '.pos.x - ' + from.x + ', ' + who + '.pos.z - ' + from.z + ')');
    await hold('keyDown', 'ArrowUp');
    await until('the car to move', async () => await gone(car) > 3, 40);
    await hold('keyUp', 'ArrowUp');

    await hold('keyDown', 'Space');
    await until('the car to stop', () => page.run('Math.abs(' + car + '.speed) < 0.3'), 30);
    await hold('keyUp', 'Space');
    await hold('keyDown', 'KeyF');
    await hold('keyUp', 'KeyF');
    await until('him to get out', () => page.run("RC.player.state.mode === 'foot' && !RC.vehicleEntry.active"), 30);

    const start = await page.run('({ x: RC.player.state.pos.x, z: RC.player.state.pos.z })');
    await hold('keyDown', 'KeyW');
    await until('him to walk', () => page.run('Math.hypot(RC.player.state.pos.x - ' + start.x +
      ', RC.player.state.pos.z - ' + start.z + ') > 1.5'), 30);
    await hold('keyUp', 'KeyW');

    assert.deepStrictEqual(page.errors, []);
  });
