/* node --test real-car/test/ — the one motorbike between friends: while one
 * rides it the others see them on it and their own is away; where they get
 * off, it stands. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function game() {
  const log = [], on = {}, sent = [];
  let bikes = [], parked = null;
  const avatar = { root: { visible: false }, rig: {}, fight: { restore() {} }, crouch: { restore() {} }, label: { visible: false, position: { set() {} } },
    shadow: { visible: true } };
  const RC = {
    lan: { role: 'host', id: 1, define() {}, on: (t, f) => { on[t] = f; }, send: (t, d, to) => sent.push([t, d.join(), to]) },
    motorbike: { entry: { x: -504, z: -170 } },
    lanWorld: { avatar: () => avatar },
    lanArms: { restore: () => { avatar.gunAway = true; } },
    lanVehicles: { bikes: () => bikes, forget: id => { bikes = bikes.filter(b => b.driver !== id); } },
    player: {
      stow: (x, z, gone) => { log.push(gone ? 'away' : 'back'); return true; },
      lay: (ex, ez, x, z) => log.push('stands ' + x + ',' + z),
      seatRider: () => log.push('sits'), unseatRider: () => log.push('off'),
      parkedAt: () => parked, burn: () => log.push('burnt')
    }
  };
  const window = { RC };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/lan/bikes.js', 'utf8'), { window, RC });
  RC.lanBikes.init();
  const mesh = { position: { x: 5, y: 0, z: 6 }, rotation: { y: 0 }, userData: { lean: { rotation: { z: 0 } } } };
  return { RC, on, sent, log, avatar, mesh, park: at => { parked = at; },
    ride: driven => { bikes = [{ driver: 2, mesh, driven, burnt: false }]; } };
}

test('a friend on the motorbike is seen on it, leaning, and it stays where they get off', () => {
  const g = game();
  g.ride(true);
  g.RC.lanBikes.update(0.1);
  assert.deepStrictEqual(g.log, ['sits', 'away']);
  assert.ok(g.avatar.root.visible && g.avatar.label.visible);
  assert.ok(g.avatar.gunAway, 'no gun left in the hand on the bars');
  g.mesh.rotation.y = 0.05;                              /* turning left */
  g.RC.lanBikes.update(0.1);
  assert.ok(g.mesh.userData.lean.rotation.z > 0);
  g.log.length = 0;
  g.ride(false);
  g.RC.lanBikes.update(0.1);
  assert.deepStrictEqual(g.log, ['off', 'back', 'stands 5,6']);
});

test('a late friend is told where the motorbike was left, and a leaver gives it back', () => {
  const g = game();
  g.park({ x: 10, z: 20, h: 1 });
  g.on.join(3);
  assert.deepStrictEqual(g.sent, [['bikeat', '1000,2000,1000', 3]]);
  g.ride(true);
  g.RC.lanBikes.update(0.1);
  g.log.length = 0;
  g.on.leave(2);
  assert.deepStrictEqual(g.log, ['off', 'back', 'stands 5,6']);
  g.RC.lanVehicles.forget(2);
  g.log.length = 0;
  g.RC.lanBikes.update(0.1);
  assert.deepStrictEqual(g.log, []);
});
