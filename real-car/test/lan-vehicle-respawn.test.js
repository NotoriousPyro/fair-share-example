/* node --test real-car/test/ — vehicles left lying in a LAN game: the host
 * times them for everybody, and all lose the same one. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');

const at = (x, z) => new THREE.Vector3(x, 0, z);
const left = { driver: '2', mesh: { position: at(400, 0) } };

/* a host (seat 1) and a friend (seat 2), each with both modules */
function game() {
  const heard = {}, friend = { x: 5, z: 0, h: Math.PI };
  function machine(id) {
    const done = { copies: [], own: [], tank: 0, stood: 0 };
    const RC = {
      lan: { id, role: id === 1 ? 'host' : 'guest', peers: [3 - id],
        define() {}, on: (type, fn) => { heard[id] = fn; },
        send: (type, data, to) => { if (!to || to === 3 - id) heard[3 - id](data, id); } },
      lanMotion: { player: () => friend },
      player: { state: { pos: at(0, 0) }, props: [], unattended: () => [],
        retire: v => done.own.push(v.mesh) },
      flight: { crafts: () => [], craft: null },
      lanVehicles: { last: () => null, abandoned: () => [], retire: d => done.copies.push(Number(d)) },
      lanTanks: { abandoned: () => [] },
      tankDrive: { tank: null, active: () => false, retire: () => done.tank++ }
    };
    const window = { RC };
    for (const file of ['vehicle-respawn.js', 'lan/vehicle-respawn.js']) {
      vm.runInNewContext(fs.readFileSync(__dirname + '/../js/' + file, 'utf8'), { window, RC, THREE });
    }
    RC.lanRespawn.init();
    return { RC, done };
  }
  const host = machine(1), guest = machine(2);
  const run = s => { for (let i = 0; i < s; i++) { host.RC.vehicleRespawn.update(1); guest.RC.vehicleRespawn.update(1); } };
  return { host, guest, friend, run };
}

test('the car a friend left goes from every screen, and from theirs', () => {
  const t = game(), car = { position: at(400, 0) };
  t.guest.RC.lanVehicles.last = () => car;
  t.guest.RC.player.unattended = () => [{ mesh: car, entry: null }];
  t.host.RC.lanVehicles.abandoned = () => t.host.done.copies.length ? [] : [left];
  t.run(299);
  assert.deepStrictEqual([t.host.done.copies, t.guest.done.own], [[], []]);
  t.run(1);
  assert.deepStrictEqual(t.host.done.copies, [2]);
  assert.deepStrictEqual(t.guest.done.own, [car]);
});

test('word of an old car does not take the one the friend has left since', () => {
  const t = game();
  t.guest.RC.player.unattended = () => [{ mesh: { position: at(800, 0) }, entry: null }];
  t.host.RC.lanVehicles.abandoned = () => t.host.done.copies.length ? [] : [left];
  /* their own timer for the far one is held off: they stand beside it */
  t.guest.RC.player.state.pos = at(800, 5);
  t.run(300);
  assert.deepStrictEqual(t.guest.done.own, []);
});

test('a friend who has it before their eyes keeps it; only the host times it', () => {
  const t = game();
  t.host.RC.lanVehicles.abandoned = () => [left];
  Object.assign(t.friend, { x: 300, z: 0, h: -Math.PI / 2 });     /* 100 m off, facing +x */
  t.run(700);
  assert.deepStrictEqual(t.host.done.copies, []);
  t.friend.h = Math.PI / 2;
  t.run(1);
  assert.deepStrictEqual(t.host.done.copies, [2], 'looked away');
});

test('a tank a friend left is discarded by them when the host says so', () => {
  const t = game(), tank = { state: { pos: at(400, 0) } };
  t.guest.RC.tankDrive.tank = tank;
  t.host.RC.lanTanks.abandoned = () => t.guest.done.tank ? [] : [{ seat: 2, tank }];
  t.run(299);
  assert.strictEqual(t.guest.done.tank, 0);
  t.run(1);
  assert.strictEqual(t.guest.done.tank, 1);
});

test('the host\'s own left car is forgotten too, so a late friend is not sent it', () => {
  const t = game(), car = { position: at(400, 0) };
  t.host.RC.lanVehicles.last = () => car;
  t.host.RC.player.unattended = () => t.host.done.own.length ? [] : [{ mesh: car, entry: null }];
  t.run(300);
  assert.deepStrictEqual(t.host.done.own, [car]);
  assert.deepStrictEqual(t.host.done.copies, [1]);
  assert.deepStrictEqual(t.guest.done.copies, [1]);
});
