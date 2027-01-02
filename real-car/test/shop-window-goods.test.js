/* node --test real-car/test/ — every trade with a window ledge stands its own
 * goods there, on the ledge and within the glass; a trade without goods still
 * says so, so the frontage knows to fall back. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = { RC: { shopInteriors: { dress() {} } } };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', 'shop-retail.js'), 'utf8'), context);
  return context.RC.shopRetail;
}

test('cafés, bistros and tea rooms stand their own goods in the window', () => {
  const retail = load();
  for (const trade of ['CAFÉ', 'BISTRO', 'TEA ROOMS']) {
    const puts = [];
    const ok = retail.window(trade, 2.4, (u, y, w, h, c) => puts.push({ u, y, w, h, c }));
    assert.strictEqual(ok, true, trade + ' has window goods');
    assert.ok(puts.length >= 8, trade + ' stands several things, got ' + puts.length);
    for (const p of puts) {
      assert.ok(p.y >= 0.63 - 1e-9, trade + ': goods stand on the ledge, not under it');
      assert.ok(Math.abs(p.u) + p.w / 2 <= 1.2 + 1e-9, trade + ': goods stay within the glass');
      assert.ok(p.w > 0 && p.h > 0, trade + ': every good has a size');
      assert.ok(typeof p.c === 'string' && p.c[0] === '#', trade + ': every good has a colour');
    }
  }
});

test('the trades that had goods keep them, and an unknown trade still declines', () => {
  const retail = load();
  for (const trade of ['BAKERY', 'CHEMIST', 'BOOKS', 'GROCER', 'HARDWARE', 'GREENGROCER']) {
    assert.strictEqual(retail.window(trade, 2.4, () => {}), true, trade + ' keeps its window goods');
  }
  assert.strictEqual(retail.window('SOLICITORS', 2.4, () => {}), false, 'a trade without goods says so');
});
