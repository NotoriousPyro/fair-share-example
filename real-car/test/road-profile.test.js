const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = vm.createContext({ console });
  context.window = context;
  const run = name => loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  run('data/map-graph');
  run('world/road-profile');
  const RC = vm.runInContext('RC', context);
  RC.roadProfile.init(RC.data.graph);
  return RC;
}

test('the profile is deterministic: same graph, same shape every load', () => {
  const a = load(), b = load();
  assert.strictEqual(a.roadProfile.segments.length, b.roadProfile.segments.length);
  for (let i = 0; i < a.roadProfile.segments.length; i++) {
    assert.strictEqual(a.roadProfile.segments[i].bumpA, b.roadProfile.segments[i].bumpA);
  }
  /* spot-check heights across the map, including on and off road */
  const spots = [[0, -300], [50, -300], [100, -200], [-300, 150], [23, 170], [400, 0], [0, 0], [500, 500]];
  for (const [x, z] of spots) {
    assert.strictEqual(a.roadProfile.heightAt(x, z), b.roadProfile.heightAt(x, z), `heightAt(${x},${z})`);
  }
});

test('every graph node stays at height 0: junctions, driveways, thresholds', () => {
  const RC = load();
  const g = RC.data.graph;
  for (const id in g.nodes) {
    const n = g.nodes[id];
    /* at the node centre the surface is the flat convention: the crest
       is sin(pi*t) = 0 at t=0 and camber fades to 0 inside the patch */
    const h = RC.roadProfile.heightAt(n.x, n.z);
    assert.ok(h <= RC.roadProfile.SURFACE_Y + 1e-9,
      `node ${id} at (${n.x},${n.z}) has height ${h}, expected <= ${RC.roadProfile.SURFACE_Y}`);
  }
});

test('long country edges between country nodes get a crest; others stay flat', () => {
  const RC = load();
  const P = RC.roadProfile;
  let crested = 0, flat = 0;
  for (const s of P.segments) {
    const a = RC.data.graph.nodes[s.edge[0]], b = RC.data.graph.nodes[s.edge[1]];
    const bothCountry = a.class === 'country' && b.class === 'country';
    if (s.cls === 'country' && bothCountry && s.len >= 80 &&
        s.edge[0] !== 'N24' && s.edge[1] !== 'N24') {
      assert.ok(s.bumpA !== 0, `${s.edge} should rise or sink`);
      assert.ok(Math.abs(s.bumpA) <= 1.5, `${s.edge} ${s.bumpA} too much`);
      crested++;
    } else if (s.cls !== 'street') {
      assert.strictEqual(s.bumpA, 0, `${s.edge} (${s.cls}, ${s.len.toFixed(0)}m) should be flat`);
      flat++;
    }
  }
  assert.ok(crested > 5, `expected several crested country edges, got ${crested}`);
  assert.ok(flat > 20, `expected many flat edges, got ${flat}`);
});

test('the crest rises mid-edge and returns to 0 at both nodes', () => {
  const RC = load();
  const P = RC.roadProfile;
  const seg = P.segments.find(s => s.cls === 'country' && s.bumpA > 0);
  assert.ok(seg, 'no crested segment found');
  const hStart = P.centerHeight(seg, 0);
  const hMid = P.centerHeight(seg, seg.len / 2);
  const hEnd = P.centerHeight(seg, seg.len);
  assert.ok(Math.abs(hStart) < 1e-12, 'crest starts at 0');
  assert.ok(Math.abs(hEnd) < 1e-12, 'crest ends at 0');
  assert.ok(Math.abs(hMid - seg.bumpA) < 1e-9, `mid crest ${hMid} != amplitude ${seg.bumpA}`);
  /* monotone rise then fall */
  const hQ1 = P.centerHeight(seg, seg.len * 0.25);
  const hQ3 = P.centerHeight(seg, seg.len * 0.75);
  assert.ok(hQ1 > 0 && hQ1 < hMid, 'rises toward mid');
  assert.ok(hQ3 > 0 && hQ3 < hMid, 'falls after mid');
});

test('camber crowns the centre, falls to 0 at the edge, fades at nodes', () => {
  const RC = load();
  const P = RC.roadProfile;
  const seg = P.segments.find(s => s.cls === 'street' && s.bumpA === 0);
  assert.ok(seg, 'no street segment');
  const d = seg.len / 2; /* mid-edge, away from node fade */
  const hCentre = P.camberHeight(seg, 0, d);
  const hEdge = P.camberHeight(seg, seg.halfW, d);
  const hBeyond = P.camberHeight(seg, seg.halfW + 1, d);
  assert.ok(hCentre > 0, 'centre is crowned');
  assert.strictEqual(hEdge, 0, 'edge has no camber');
  assert.strictEqual(hBeyond, 0, 'beyond the edge has no camber');
  /* symmetric */
  assert.strictEqual(P.camberHeight(seg, -seg.halfW / 2, d), P.camberHeight(seg, seg.halfW / 2, d));
  /* fades to 0 at the node */
  assert.strictEqual(P.camberHeight(seg, 0, 0), 0, 'no camber at the node');
});

test('heightAt: on-road follows the surface, verge blends, off-road is 0', () => {
  const RC = load();
  const P = RC.roadProfile;
  /* mid-point of a crested country edge, on the centreline */
  const seg = P.segments.find(s => s.cls === 'country' && s.bumpA > 0);
  assert.ok(seg);
  const mx = (seg.ax + seg.bx) / 2, mz = (seg.az + seg.bz) / 2;
  const hCentre = P.heightAt(mx, mz);
  assert.ok(hCentre > P.SURFACE_Y, `crest centre ${hCentre} should be above flat surface`);
  /* on the road edge: crest but no camber */
  const ex = mx + seg.nx * seg.halfW, ez = mz + seg.nz * seg.halfW;
  const hEdge = P.heightAt(ex, ez);
  assert.ok(hEdge > P.SURFACE_Y, 'edge follows the crest');
  assert.ok(hEdge < hCentre, 'edge lower than crowned centre');
  /* in the verge: blends down toward 0 */
  const vx = mx + seg.nx * (seg.halfW + 1 + P.VERGE_W / 2);
  const vz = mz + seg.nz * (seg.halfW + 1 + P.VERGE_W / 2);
  const hVerge = P.heightAt(vx, vz);
  assert.ok(hVerge >= 0 && hVerge < hEdge, `verge ${hVerge} blends below edge ${hEdge}`);
  /* far off-road: flat ground */
  assert.strictEqual(P.heightAt(700, 700), 0);
});

test('sample returns height, unit normal, material and drainage', () => {
  const RC = load();
  const P = RC.roadProfile;
  /* on a flat city street centre */
  const citySeg = P.segments.find(s => s.cls === 'street' && s.bumpA === 0);
  const cx = (citySeg.ax + citySeg.bx) / 2, cz = (citySeg.az + citySeg.bz) / 2;
  const s1 = P.sample(cx, cz);
  assert.ok(s1.height > 0, 'street has surface height');
  assert.ok(Math.abs(Math.hypot(s1.normal.x, s1.normal.y, s1.normal.z) - 1) < 1e-6, 'unit normal');
  assert.ok(s1.normal.y > 0.9, 'near-flat normal on a street');
  assert.strictEqual(s1.material, 'street');
  /* off-road */
  const s2 = P.sample(700, 700);
  assert.strictEqual(s2.height, 0);
  assert.strictEqual(s2.material, 'ground');
  assert.strictEqual(s2.normal.y, 1, 'flat ground normal points up');
  /* on a crest slope: normal tilts, drainage points downhill */
  const seg = P.segments.find(s => s.cls === 'country' && s.bumpA > 0);
  const qx = seg.ax + seg.ux * seg.len * 0.25, qz = seg.az + seg.uz * seg.len * 0.25;
  const s3 = P.sample(qx, qz);
  assert.ok(s3.normal.y < 1, 'normal tilts on the slope');
  const drain = Math.hypot(s3.drainage.x, s3.drainage.z);
  assert.ok(drain > 0.5, 'drainage points somewhere on a slope');
  /* drainage runs downhill: stepping along it lowers the height */
  const h0 = P.heightAt(qx, qz);
  const h1 = P.heightAt(qx + s3.drainage.x * 2, qz + s3.drainage.z * 2);
  assert.ok(h1 < h0, `drainage downhill: ${h0} -> ${h1}`);
});

test('Mill Lane and its house entrances stay flat', () => {
  const RC = load();
  const P = RC.roadProfile;
  for (const s of P.segments) {
    if (s.cls !== 'lane') continue;
    assert.strictEqual(s.bumpA, 0, `lane ${s.edge} stays flat`);
    /* height along the lane centreline is the flat surface convention */
    for (let t = 0; t <= 1; t += 0.25) {
      const x = s.ax + (s.bx - s.ax) * t, z = s.az + (s.bz - s.az) * t;
      const h = P.heightAt(x, z);
      assert.ok(h <= P.SURFACE_Y + P.CROWNS.lane + 1e-9,
        `lane point t=${t} height ${h} within flat + camber`);
    }
  }
});

test('materialAt reports the surface under a point', () => {
  const RC = load();
  const P = RC.roadProfile;
  const seg = P.segments.find(s => s.cls === 'country' && s.bumpA > 0);
  const mx = (seg.ax + seg.bx) / 2, mz = (seg.az + seg.bz) / 2;
  assert.strictEqual(P.materialAt(mx, mz), 'country');
  /* on the gravel shoulder */
  const sx = mx + seg.nx * (seg.halfW + 0.5), sz = mz + seg.nz * (seg.halfW + 0.5);
  assert.strictEqual(P.materialAt(sx, sz), 'shoulder');
  /* in the verge */
  const vx = mx + seg.nx * (seg.halfW + 1 + P.VERGE_W / 2);
  const vz = mz + seg.nz * (seg.halfW + 1 + P.VERGE_W / 2);
  assert.strictEqual(P.materialAt(vx, vz), 'verge');
  /* far away */
  assert.strictEqual(P.materialAt(700, 700), 'ground');
});

test('country roads dip as well as rise, and some streets climb gently', () => {
  const P = load().roadProfile;
  const of = cls => P.segments.filter(s => s.cls === cls && s.bumpA !== 0);
  assert.ok(of('country').some(s => s.bumpA > 0) && of('country').some(s => s.bumpA < 0));
  assert.ok(of('street').length >= 5);
  assert.ok(of('street').every(s => s.bumpA > 0 && s.bumpA <= 0.7));
  assert.strictEqual(of('arterial').length + of('highway').length + of('lane').length, 0);
});

test('the land beside a sloping road is as high as the road, and level at its ends', () => {
  const P = load().roadProfile;
  for (const s of P.segments.filter(s => s.bumpA !== 0)) {
    const at = (d, side) => [s.ax + s.ux * d + s.nx * side, s.az + s.uz * d + s.nz * side];
    const mid = s.len / 2;
    assert.ok(Math.abs(P.groundAt(...at(mid, s.core - 0.1)) - s.bumpA) < 1e-9, String(s.edge));
    assert.strictEqual(P.groundAt(...at(mid, s.core + s.blend + 0.1)), 0, String(s.edge));
    assert.strictEqual(P.groundAt(...at(s.flat, 0)), 0);
    assert.ok(P.sloped(...at(mid, 0), ...at(mid, 0)));
    assert.ok(Math.abs(P.heightAt(...at(mid, s.halfW)) - s.bumpA - P.SURFACE_Y) < 1e-9);
  }
});
