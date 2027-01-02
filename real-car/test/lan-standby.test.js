/* node --test real-car/test/ — the one standby ambulance between friends:
 * while one drives it ours is away, and where they get out, it stands. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function game() {
  const log = [], on = {};
  let seen = [];
  const RC = {
    lan: { role: 'host', id: 1, define() {}, on: (t, f) => { on[t] = f; }, send() {} },
    data: { parkedCars: [{ x: -261.5, z: -317, standby: true }] },
    lanVehicles: { standby: () => seen, forget: () => { seen = []; } },
    player: {
      stow: (x, z, gone) => { log.push(gone ? 'away' : 'back'); return true; },
      lay: (ex, ez, x, z) => log.push('stands ' + x + ',' + z),
      burn: () => log.push('burnt'), standBack() {}, parkedAt: () => null
    }
  };
  const window = { RC };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/lan/standby-ambulance.js', 'utf8'), { window, RC });
  RC.lanStandby.init();
  const mesh = { position: { x: 5, z: 6 }, rotation: { y: 0 } };
  return { RC, on, log, see: driven => { seen = [{ driver: 2, mesh, driven, at: { x: 9, z: 8, h: 0 } }]; } };
}

test('a friend drives the ambulance: ours is away, then stands where they got out', () => {
  const g = game();
  g.see(true);
  g.RC.lanStandby.update();
  g.RC.lanStandby.update();
  assert.deepStrictEqual(g.log, ['away']);
  g.log.length = 0;
  g.see(false);
  g.RC.lanStandby.update();
  assert.deepStrictEqual(g.log, ['back', 'stands 9,8']);
});

test('one who leaves the game in it gives it back where last seen', () => {
  const g = game();
  g.see(true);
  g.RC.lanStandby.update();
  g.log.length = 0;
  g.on.leave(2);
  assert.deepStrictEqual(g.log, ['back', 'stands 5,6']);
});
