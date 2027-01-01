const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');

const at = (x, z) => ({ x, y: 0, z, distanceTo(o) { return Math.hypot(this.x - o.x, this.z - o.z); } });

function load(lan, cam) {
  const stood = [], retired = [], told = [];
  const craft = (x, burnt) => ({ mesh: { position: at(x, 0), userData: {} }, home: at(0, 500), burnt });
  const crafts = [craft(900, { group: {} }), craft(700, null)];
  const RC = {
    player: { state: { pos: at(0, 0) }, props: [], unattended: () => [], retire: v => retired.push(v) },
    flight: { crafts: () => crafts, craft: null, stand: c => stood.push(c) },
    traffic: { vehicles: [] }, lanAircraft: { retired: i => told.push(i) }, lan,
    lanVehicles: { abandoned: () => [] }, lanMotion: { player: () => lan && lan.friend },
    camera: cam ? { camera: cam } : undefined
  };
  const window = { RC };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/vehicle-respawn.js', 'utf8'), { window, RC, THREE });
  const run = s => { for (let i = 0; i < s; i++) RC.vehicleRespawn.update(1); };
  return { RC, crafts, stood, retired, told, run };
}

test('a wreck and a strayed aircraft stand again after five minutes left alone', () => {
  const t = load();
  t.run(299);
  assert.strictEqual(t.stood.length, 0);
  t.run(1);
  assert.strictEqual(t.stood.length, 2);
});

test('coming back, flying it or something on its spot keeps it there', () => {
  const t = load();
  t.run(200);
  t.RC.player.state.pos = at(900, 10);
  t.RC.flight.craft = t.crafts[1];
  t.run(200);
  assert.strictEqual(t.stood.length, 0);
  t.RC.player.state.pos = at(0, 0);
  t.RC.flight.craft = null;
  t.RC.traffic.vehicles.push({ x: 0, z: 500 });
  t.run(400);
  assert.strictEqual(t.stood.length, 0);
  t.RC.traffic.vehicles.length = 0;
  t.run(1);
  assert.strictEqual(t.stood.length, 2);
});

test('in a LAN game the host restores aircraft and a friend nearby holds them', () => {
  const guest = load({ id: 2, role: 'guest', peers: [1] });
  guest.run(400);
  assert.strictEqual(guest.stood.length, 0);
  const lan = { id: 1, role: 'host', peers: [2], friend: at(900, 0) };
  const host = load(lan);
  host.run(400);
  assert.deepStrictEqual(host.stood, [host.crafts[1]]);
  assert.deepStrictEqual(host.told, [1]);
});

test('what the camera sees waits: the wreck, or its empty stand', () => {
  /* the wreck at (900, 0) fills the view; the strayed one at (700, 0) is beyond notice */
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 3000);
  cam.position.set(900, 5, 60);
  cam.lookAt(900, 0, 0);
  cam.updateMatrixWorld(true);
  const t = load(null, cam);
  t.run(400);
  assert.deepStrictEqual(t.stood, [t.crafts[1]], 'only the one out of view stands again');
  cam.lookAt(900, 0, 120);
  cam.updateMatrixWorld(true);
  t.run(1);
  assert.strictEqual(t.stood.length, 2, 'both stand again once nothing is in view');
  /* the empty stand in view holds both, though neither wreck is in view */
  const cam2 = new THREE.PerspectiveCamera(60, 1, 0.1, 3000);
  cam2.position.set(0, 5, 560);
  cam2.lookAt(0, 0, 500);
  cam2.updateMatrixWorld(true);
  const t2 = load(null, cam2);
  t2.run(400);
  assert.strictEqual(t2.stood.length, 0, 'the stand in view: nothing is cleared');
  cam2.lookAt(0, 0, 620);
  cam2.updateMatrixWorld(true);
  t2.run(1);
  assert.strictEqual(t2.stood.length, 2, 'stand out of view: both stand again');
});
