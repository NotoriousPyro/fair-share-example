/* node --test real-car/test/ — robbing the bank: once only, the bag, LAN. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function game(save, lan) {
  const reports = [], taken = new Set(), handlers = {};
  const data = save || { robbed: {}, heist: 0 };
  const state = { app: 'play', wallet: 200 };
  const RC = {
    app: { getState: () => state.app },
    save: { load: () => data, save() {}, addWallet: n => { state.wallet += n; } },
    police: { state: { wanted: 0 }, report: event => reports.push(event) },
    player: { state: { mode: 'foot', pos: { x: 0, z: 0 } }, touch: () => false },
    models: { bank: { vaultLocked: false, inside: () => true, vaultDoor: () => ({ x: 0, z: 0 }),
      loot: () => ['drawer-1', 'vault-1'].map(id => ({ id, kind: id.split('-')[0], taken: taken.has(id), position: { x: 9, z: 9 } })),
      take: id => taken.add(id) } },
    data: { pois: { shop: { x: 50, z: 50 } } },
    hud: { flash() {} },
    lan: lan && Object.assign(lan, { define() {}, on: (type, fn) => { handlers[type] = fn; } })
  };
  const document = { createElement: () => ({ style: {} }), body: { appendChild() {}, classList: { contains: () => false } } };
  const window = { RC };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/bank-robbery.js'), 'utf8'), { window, RC, document });
  const wait = seconds => { for (let i = 0; i < seconds * 10; i++) RC.bankRobbery.update(0.1); };
  RC.bankRobbery.update(0);
  return { RC, data, state, reports, taken, handlers, wait, rob: RC.bankRobbery };
}

test('the cash goes once, is his only after he got away, and the alarm calls', () => {
  const g = game();
  g.rob.take('drawer-1');
  g.rob.take('drawer-1');
  assert.strictEqual(g.data.heist, 60);
  assert.strictEqual(g.state.wallet, 200, 'still in the bag');
  g.RC.police.state.wanted = 1;
  g.wait(20);
  assert.ok(g.reports.includes('alarm'));
  assert.strictEqual(g.state.wallet, 200, 'not while they are after him');
  g.RC.police.state.wanted = 0;
  g.wait(6);
  assert.deepStrictEqual([g.state.wallet, g.data.heist], [260, 0]);

  const back = game(JSON.parse(JSON.stringify(g.data)));
  back.rob.clear();
  back.wait(1);
  back.rob.take('drawer-1');
  assert.strictEqual(back.data.heist, 0, 'not a second time');
  assert.ok(back.taken.has('drawer-1'), 'the drawer stays empty');
});

test('caught, he loses the bag; reloading does not shake the police off', () => {
  const g = game();
  g.rob.take('drawer-1');
  const reloaded = game(JSON.parse(JSON.stringify(g.data)));
  reloaded.rob.clear();
  reloaded.wait(1);
  assert.deepStrictEqual(reloaded.reports, ['alarm', 'alarm']);
  g.state.app = 'busted';
  g.rob.update(0);
  assert.deepStrictEqual([g.data.heist, g.state.wallet], [0, 200]);
});

test('in a LAN game the first to ask gets it', () => {
  const sent = [];
  const host = game(null, { role: 'host', id: 1, send: (t, d, to) => sent.push([d, to]) });
  host.handlers.heist([0, 0], 2);
  host.handlers.heist([0, 0], 3);
  host.rob.take('drawer-1');
  assert.deepStrictEqual(sent.map(s => [...s[0]]), [[0, 2], [0, 0]]);
  assert.strictEqual(host.data.heist, 0);

  const guest = game(null, { role: 'guest', id: 2, send() {} });
  guest.rob.take('drawer-1');
  assert.strictEqual(guest.data.heist, 0, 'not before the host says so');
  guest.handlers.heist([0, 2], 1);
  assert.strictEqual(guest.data.heist, 60);
});
