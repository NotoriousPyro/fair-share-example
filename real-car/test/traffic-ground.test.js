const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function load(withTraffic) {
  const context = vm.createContext({ console });
  context.window = context;
  context.THREE = THREE;
  const run = name => loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  run('data/map-graph');
  run('world/road-profile');
  const RC = vm.runInContext('RC', context);
  RC.roadProfile.init(RC.data.graph);
  /* tolerated missing: before the module exists the mirror test must
     fail on the car's height, not on the file load */
  try { run('traffic-ground'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (withTraffic) run('traffic');
  return RC;
}

/* the tallest crest on the map: a country edge with the largest bump */
function crest(RC) {
  let best = null;
  for (const s of RC.roadProfile.segments) {
    if (s.bumpA > 0 && (!best || s.bumpA > best.bumpA)) best = s;
  }
  return best;
}

test('mirror puts a guest car on the surface, not at y=0', () => {
  const RC = load(true);
  const s = crest(RC);
  assert.ok(s && s.bumpA > 0.5, 'map has a tall crest edge');
  /* mid-crest, in the lane, heading along the edge */
  const x = (s.ax + s.bx) / 2, z = (s.az + s.bz) / 2;
  const yaw = Math.atan2(-s.ux, -s.uz);
  const surface = RC.roadProfile.heightAt(x, z);
  assert.ok(surface > 0.5, `crest surface is ${surface}`);
  RC.traffic.mirror([{ id: 't1', type: 'sedan', colour: 0, x, z, h: yaw, siren: false }], 0.016);
  const v = RC.traffic.vehicles[0];
  assert.ok(v && v.mesh, 'mirror created the vehicle');
  assert.ok(Math.abs(v.mesh.position.y - surface) < 0.35,
    `car y ${v.mesh.position.y} against surface ${surface}`);
});

test('the contact sampler gives signed height, pitch and camber roll', () => {
  const RC = load(false);
  assert.ok(RC.trafficGround, 'traffic-ground module loads');
  const s = crest(RC);
  const contacts = [
    { x: -0.8, z: -1.3 }, { x: 0.8, z: -1.3 },
    { x: -0.8, z: 1.3 }, { x: 0.8, z: 1.3 }
  ];
  /* mid-crest, centred: all four wheels high, no pitch */
  const mid = RC.trafficGround.sample(contacts, (s.ax + s.bx) / 2, (s.az + s.bz) / 2,
    Math.atan2(-s.ux, -s.uz));
  assert.ok(mid.y > 0.5, `mid-crest height ${mid.y}`);
  assert.ok(Math.abs(mid.pitch) < 0.02, `mid-crest pitch ${mid.pitch}`);
  /* a quarter along the crest: the grade pitches the car */
  const qx = s.ax + (s.bx - s.ax) * 0.25, qz = s.az + (s.bz - s.az) * 0.25;
  const quarter = RC.trafficGround.sample(contacts, qx, qz, Math.atan2(-s.ux, -s.uz));
  assert.ok(Math.abs(quarter.pitch) > 0.01, `quarter-crest pitch ${quarter.pitch}`);
  /* off the centreline on a crowned road: camber rolls the car,
     outer wheel lower than inner */
  const off = RC.trafficGround.sample(contacts, (s.ax + s.bx) / 2 + s.nx * (s.halfW - 0.5),
    (s.az + s.bz) / 2 + s.nz * (s.halfW - 0.5), Math.atan2(-s.ux, -s.uz));
  assert.ok(Math.abs(off.roll) > 0.005, `camber roll ${off.roll}`);
  /* a flat junction node stays at the surface convention */
  const g = RC.data.graph;
  const node = g.nodes[Object.keys(g.nodes)[0]];
  const flat = RC.trafficGround.sample(contacts, node.x, node.z, 0);
  assert.ok(Math.abs(flat.y - RC.roadProfile.SURFACE_Y) < 0.05,
    `node height ${flat.y}`);
});

test('the sampler caches an unmoved pose', () => {
  const RC = load(false);
  const s = crest(RC);
  const contacts = [{ x: -0.8, z: -1.3 }, { x: 0.8, z: -1.3 }, { x: -0.8, z: 1.3 }, { x: 0.8, z: 1.3 }];
  let calls = 0;
  const counted = (x, z) => { calls++; return RC.roadProfile.heightAt(x, z); };
  const x = (s.ax + s.bx) / 2, z = (s.az + s.bz) / 2, yaw = Math.atan2(-s.ux, -s.uz);
  RC.trafficGround.sample(contacts, x, z, yaw, counted);
  const first = calls;
  assert.ok(first >= 4, `first sample made ${first} height queries`);
  RC.trafficGround.sample(contacts, x, z, yaw, counted);
  assert.strictEqual(calls, first, 'same pose does not resample');
  RC.trafficGround.sample(contacts, x + 0.5, z, yaw, counted);
  assert.ok(calls > first, 'a moved pose resamples');
});

test("a guest's copy is lifted by the guest's own kerb under one side", () => {
  const RC = load(true);
  const s = crest(RC);
  const x = (s.ax + s.bx) / 2, z = (s.az + s.bz) / 2;
  const row = { id: 't1', type: 'sedan', colour: 0, x, z, h: Math.atan2(-s.ux, -s.uz), siren: false };
  /* heading along (ux, uz): its right is (-uz, ux) */
  const right = (px, pz) => (px - x) * -s.uz + (pz - z) * s.ux;
  RC.car = { groundHeight: (px, pz) => (right(px, pz) > 0 ? 0.15 : 0) };
  RC.traffic.mirror([row], 0.016);
  const mesh = RC.traffic.vehicles[0].mesh;
  assert.ok(Math.abs(mesh.position.y - 0.075) < 1e-6, `car y ${mesh.position.y}`);
  assert.ok(mesh.rotation.z > 0.05, `roll ${mesh.rotation.z}`);
});
