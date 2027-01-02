/* node --test real-car/test/ — the upper floors are furnished to the
   standard of the ground floor: every variant equally, with the
   household's colours, light baked from its own windows and lamps, clear
   doors and stairs, and loot anchors on every room's surfaces. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');
const THREE = require('../js/vendor/three.min.js');

const root = path.join(__dirname, '..');

function load() {
  const RC = { models: {} };
  const fakeGrad = { addColorStop() {} };
  const fakeCtx = { createRadialGradient: () => fakeGrad, fillRect() {}, fillStyle: null };
  const document = { createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx }) };
  const ctx = { window: { RC }, RC, THREE, performance, console, document };
  vm.createContext(ctx);
  for (const f of ['js/models/interiors.js', 'js/models/upper-furnishings.js', 'js/models/upper-rooms.js']) {
    loadScript(ctx, path.join(root, f));
  }
  return RC;
}

/* a street plan as streetPlan makes one: shell metres, stairs already on
   the mirrored side, windows on every wall */
function makePlan(variant, W, D, H, floors) {
  const m = variant % 2 ? -1 : 1;
  const X = W / 2, Z = D / 2;
  const nx = 6, nz = 4, bayX = W / nx, bayZ = D / nz;
  const windows = [];
  for (let i = 0; i < nx; i++) {
    const x = (i + 0.5) * bayX - X;
    windows.push([x, Z, bayX / 2, 1.5, 0.7], [x, -Z, bayX / 2, 1.5, 0.7]);
  }
  for (let i = 0; i < nz; i++) {
    const z = (i + 0.5) * bayZ - Z;
    windows.push([X, z, bayZ / 2, 1.5, 0.7], [-X, z, bayZ / 2, 1.5, 0.7]);
  }
  const side = -m, wall = side * (X - 0.1), inner = wall - side * 0.95;
  const x0 = Math.min(wall, inner), x1 = Math.max(wall, inner);
  const zBottom = Z - 1.0, zTop = zBottom - 2.5;
  const storey = Math.max(2.7, (H - 0.28) / floors);
  const levels = [0], openings = [], flights = [];
  for (let k = 1; k < floors; k++) {
    levels.push(k * storey);
    openings.push({ level: k, x0: x0, z0: zTop, x1: x1, z1: zBottom });
    flights.push({ x0: x0, x1: x1, zBottom: zBottom, zTop: zTop, from: (k - 1) * storey, to: k * storey, steps: 14 });
  }
  return { kind: 'street:' + variant + ':' + W + ':' + D + ':' + H, floorY: 0.28,
    outline: [[-X, Z], [X, Z], [X, -Z], [-X, -Z]], front: { x: 0, z: Z },
    windows: windows, doors: [],
    stairs: { side: side, levels: levels, flights: flights, openings: openings, landings: [] } };
}

function pieces(g) {
  let n = 0;
  g.traverse(o => { if (o.userData && o.userData.item) n++; });
  return n;
}

function overlaps(a, b) {
  return a.x0 < b.x1 - 0.01 && a.x1 > b.x0 + 0.01 && a.z0 < b.z1 - 0.01 && a.z1 > b.z0 + 0.01;
}

const RC = load();
const UF = RC.models.upperFurnishings;
const build = RC.models.upperRooms.build;

test('every variant builds a floor with its rooms, doors and windows', () => {
  for (let v = 0; v < 8; v++) {
    const g = build(makePlan(v, 12, 8, 5.6, 2), 1);
    assert.ok(g, 'variant ' + v);
    assert.strictEqual(g.userData.rooms.length, 3);
    assert.strictEqual(g.userData.doors.length, 2);
    assert.ok(g.userData.windows.length > 8);
    assert.ok(g.children.length > 10, 'variant ' + v + ' has geometry');
  }
  const top = build(makePlan(5, 14, 10, 8.4, 3), 2);
  assert.ok(top && top.userData.rooms.length === 3, 'the top of a three-storey home');
});

test('every variant is equally furnished', () => {
  let min = Infinity;
  for (let v = 0; v < 8; v++) {
    const n = pieces(build(makePlan(v, 12, 8, 5.6, 2), 1));
    min = Math.min(min, n);
  }
  assert.ok(min >= 12, 'the sparsest floor still has ' + min + ' pieces');
});

test('every bathroom has its fixtures, whichever wall its door lies on', () => {
  for (let v = 0; v < 8; v++) {
    const g = build(makePlan(v, 12, 8, 5.6, 2), 1);
    const names = {};
    g.traverse(o => {
      if (!o.userData || !o.userData.item) return;
      const n = Array.isArray(o.userData.item) ? o.userData.item[0] : o.userData.item;
      names[n] = (names[n] || 0) + 1;
    });
    assert.ok(names.tub >= 1, 'variant ' + v + ' has a tub');
    assert.ok(names.towels >= 2, 'variant ' + v + ' has towels');
    assert.ok(names.vanity >= 1 && names.toilet >= 1, 'variant ' + v + ' has a vanity and a toilet');
    const funcs = g.userData.rooms.map(r => r['function']);
    if (funcs.includes('bedroom') || funcs.includes('child'))
      assert.ok(names.bed >= 1, 'variant ' + v + ' has a bed');
  }
});

/* the game's files that plan, furnish and build a street house's floors */
function street() {
  const fakeGrad = { addColorStop() {} };
  const fakeCtx = {
    createRadialGradient: () => fakeGrad, createLinearGradient: () => fakeGrad,
    fillRect() {}, clearRect() {}, drawImage() {}, fillStyle: null, strokeStyle: null,
    beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fill() {}, arc() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, fillText() {},
    measureText: () => ({ width: 0 }), getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData() {}, createPattern: () => null
  };
  const document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => fakeCtx, style: {} }),
    createElementNS: () => ({ style: {} })
  };
  const RC2 = { models: {} };
  const ctx = { window: { RC: RC2 }, RC: RC2, THREE, performance, console, document,
    Image: function () { return {}; }, requestAnimationFrame: () => 0 };
  vm.createContext(ctx);
  for (const f of ['js/models/buildings.js', 'js/models/house-stairs.js',
      'js/models/interiors.js', 'js/models/upper-furnishings.js', 'js/models/upper-rooms.js']) {
    loadScript(ctx, path.join(root, f));
  }
  return RC2;
}

/* the real street plans, not only synthetic ones: the small homes are the
   tightest fit for a bed and a tub upstairs */
test('the real small homes still fit a bed and a tub upstairs', () => {
  const RC2 = street();
  const kinds = [[5, 10, 8, 5], [4, 10, 8, 5], [1, 10, 8, 5], [0, 10, 10, 5.6], [3, 10, 8, 5]];
  for (const [v, w, d, h] of kinds) {
    const plan = RC2.models.interiors.streetPlan(v, w, d, h);
    const g = RC2.models.upperRooms.build(plan, 1);
    assert.ok(g, 'plan ' + plan.kind + ' builds');
    const names = {};
    g.traverse(o => {
      if (!o.userData || !o.userData.item) return;
      const n = Array.isArray(o.userData.item) ? o.userData.item[0] : o.userData.item;
      names[n] = (names[n] || 0) + 1;
    });
    const funcs = g.userData.rooms.map(r => r['function']);
    if (funcs.includes('bedroom') || funcs.includes('child'))
      assert.ok(names.bed >= 1, plan.kind + ' has a bed upstairs');
    if (funcs.includes('bath')) {
      assert.ok(names.tub >= 1, plan.kind + ' has a tub upstairs');
      assert.ok(names.toilet >= 1 && names.vanity >= 1, plan.kind + ' has a toilet and a vanity');
    }
  }
});

test('the furniture stands where its anchors say, not piled at the origin', () => {
  for (let v = 0; v < 8; v++) {
    const g = build(makePlan(v, 12, 8, 5.6, 2), 1);
    g.updateMatrixWorld(true);
    const d = g.userData;
    let checked = 0, far = 0;
    g.traverse(o => {
      if (!o.userData || !o.userData.item) return;
      const name = Array.isArray(o.userData.item) ? o.userData.item[0] : o.userData.item;
      if (name === 'curtain') return;
      const bb = new THREE.Box3().setFromObject(o);
      if (bb.isEmpty()) return;
      const c = bb.getCenter(new THREE.Vector3());
      const inside = d.rooms.some(r => c.x >= r.x0 - 0.8 && c.x <= r.x1 + 0.8 &&
        c.z >= r.z0 - 0.8 && c.z <= r.z1 + 0.8);
      assert.ok(inside, 'variant ' + v + ': ' + name + ' stands inside a room at ' +
        c.x.toFixed(2) + ',' + c.z.toFixed(2));
      if (Math.hypot(c.x, c.z) > 2.5) far++;
      checked++;
    });
    assert.ok(checked > 5, 'variant ' + v + ': pieces checked');
    assert.ok(far >= 3, 'variant ' + v + ': pieces stand out in the rooms, ' +
      'not piled at the origin (' + far + ' of ' + checked + ' far out)');
  }
});

test('room functions differ between households and floors', () => {
  const mains = new Set(), landings = new Set();
  for (let v = 0; v < 8; v++) {
    for (const k of [1, 2]) {
      const g = build(makePlan(v, 12, 8, k === 2 ? 8.4 : 5.6, k === 2 ? 3 : 2), k);
      if (!g) continue;
      g.userData.rooms.forEach(r => {
        if (r.name === 'landing') landings.add(r['function']);
        else if (r.name !== 'bath') mains.add(r['function']);
      });
    }
  }
  assert.ok(mains.size >= 3, 'main rooms: ' + [...mains].join(','));
  assert.ok(landings.size >= 2, 'landings: ' + [...landings].join(','));
});

test('each household keeps its own colours', () => {
  assert.notStrictEqual(UF.themeOf(0).wall.join(), UF.themeOf(2).wall.join());
  assert.notStrictEqual(UF.themeOf(0).wood, UF.themeOf(2).wood);
  /* and the walls actually take them */
  function wallSum(v) {
    const g = build(makePlan(v, 12, 8, 5.6, 2), 1);
    let sum = 0, best = null;
    g.traverse(o => {
      if (o.isMesh && o.geometry.attributes.lampTint && (!best ||
          o.geometry.attributes.position.count > best.geometry.attributes.position.count)) best = o;
    });
    const c = best.geometry.attributes.color.array;
    for (let i = 0; i < c.length; i += 97) sum += c[i];
    return sum;
  }
  assert.notStrictEqual(wallSum(0).toFixed(3), wallSum(2).toFixed(3));
});

test('light is baked from the floor’s own windows and lamps, not flat', () => {
  const g = build(makePlan(2, 12, 8, 5.6, 2), 1);
  let best = null;
  g.traverse(o => {
    if (o.isMesh && o.geometry.attributes.lampTint && (!best ||
        o.geometry.attributes.position.count > best.geometry.attributes.position.count)) best = o;
  });
  const col = best.geometry.attributes.color.array, lamp = best.geometry.attributes.lampTint.array;
  let lo = 1e9, hi = -1e9, diff = 0;
  for (let i = 0; i < col.length; i += 3) {
    const lum = (col[i] + col[i + 1] + col[i + 2]) / 3;
    lo = Math.min(lo, lum); hi = Math.max(hi, lum);
    diff += Math.abs(col[i] - lamp[i]);
  }
  assert.ok(hi - lo > 0.05 * Math.max(hi, 0.001), 'day light varies across the floor');
  assert.ok(diff / (col.length / 3) > 0.005, 'night light differs from day');

  /* a face towards a window is brighter by day than the face away */
  const room = { x0: -3, x1: 3, z0: -3, z1: 3, bright: 1, lit: 1, lamps: [],
    windows: [{ p: [[3, 1.5, -1], [3, 1.5, 1]], n: [-1, 0], area: 2 }] };
  function facePart(nx, x) {
    return { pos: new Float32Array([x === undefined ? nx * 0.5 : x, 1, 0]), nor: new Float32Array([nx, 0, 0]),
      css: [0.5, 0.5, 0.5], glow: 0, map: 'plaster' };
  }
  const toWindow = facePart(1), away = facePart(-1);
  UF.bakePart(toWindow, [room], 2.5, null, true, room);
  UF.bakePart(away, [room], 2.5, null, true, room);
  assert.ok(toWindow.day[0] > away.day[0] * 1.2,
    'window face ' + toWindow.day[0].toFixed(3) + ' vs away ' + away.day[0].toFixed(3));

  /* and a lamp warms the night near it more than far away */
  const lampRoom = { x0: -3, x1: 3, z0: -3, z1: 3, bright: 1, lit: 1, windows: [],
    lamps: [{ p: [0, 2.4, 0], power: 1 }] };
  const near = facePart(1, 0.5), far = facePart(1, 2.5);
  UF.bakePart(near, [lampRoom], 2.5, null, true, lampRoom);
  UF.bakePart(far, [lampRoom], 2.5, null, true, lampRoom);
  assert.ok(near.lamp[0] > far.lamp[0] * 1.2,
    'near lamp ' + near.lamp[0].toFixed(3) + ' vs far ' + far.lamp[0].toFixed(3));
});

test('doors, the stair well and the way through stay clear', () => {
  for (let v = 0; v < 8; v++) {
    const plan = makePlan(v, 12, 8, 5.6, 2);
    const g = build(plan, 1);
    const d = g.userData, H = d.height, X = 6, Z = 4;
    const well = d.well;
    /* no furniture in a doorway or on the well */
    d.colliders.forEach(c => {
      const thin = Math.min(c.x1 - c.x0, c.z1 - c.z0) <= 0.2;
      if (c.top > H - 0.1 || thin) return;   /* walls and guards */
      d.doors.forEach(door => {
        /* the passage in front of the shut leaf and the standing leaf */
        [{ b: door.shut, m: 0.35 }, { b: door.collider, m: 0.15 }].forEach(({ b, m }) => {
          const zone = { x0: b.x0 - m, x1: b.x1 + m, z0: b.z0 - m, z1: b.z1 + m };
          assert.ok(!overlaps(c, zone), 'variant ' + v + ': furniture in a doorway');
        });
      });
      assert.ok(!overlaps(c, { x0: well.x0 - 0.3, x1: well.x1 + 0.3, z0: well.z0 - 0.3, z1: well.z1 + 0.3 }),
        'variant ' + v + ': furniture on the stair well');
    });
    /* walk from the stair head to each door over what is left */
    const step = 0.15, cols = Math.ceil(2 * X / step), rows = Math.ceil(2 * Z / step);
    const blocked = new Uint8Array(cols * rows);
    function cell(x, z) {
      return [Math.floor((x + X) / step), Math.floor((z + Z) / step)];
    }
    d.colliders.forEach(c => {
      if (c.top <= 0.4) return;
      const [i0, j0] = cell(c.x0, c.z0), [i1, j1] = cell(c.x1, c.z1);
      for (let i = Math.max(0, i0); i <= Math.min(cols - 1, i1); i++)
        for (let j = Math.max(0, j0); j <= Math.min(rows - 1, j1); j++) blocked[j * cols + i] = 1;
    });
    const [wi0, wj0] = cell(well.x0, well.z0), [wi1, wj1] = cell(well.x1, well.z1);
    for (let i = Math.max(0, wi0); i <= Math.min(cols - 1, wi1); i++)
      for (let j = Math.max(0, wj0); j <= Math.min(rows - 1, wj1); j++) blocked[j * cols + i] = 1;
    const start = cell((well.x0 + well.x1) / 2, well.z0 - 0.5);
    assert.ok(!blocked[start[1] * cols + start[0]], 'variant ' + v + ': the stair head is walkable');
    const seen = new Uint8Array(cols * rows), queue = [start[1] * cols + start[0]];
    seen[queue[0]] = 1;
    for (let h = 0; h < queue.length; h++) {
      const c = queue[h], i = c % cols, j = (c - i) / cols;
      [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].forEach(([a, b]) => {
        if (a < 0 || b < 0 || a >= cols || b >= rows) return;
        const n = b * cols + a;
        if (!seen[n] && !blocked[n]) { seen[n] = 1; queue.push(n); }
      });
    }
    d.doors.forEach(door => {
      const room = d.rooms.find(r => r.name === door.room);
      const sx = (door.shut.x0 + door.shut.x1) / 2, sz = (door.shut.z0 + door.shut.z1) / 2;
      const rx = (room.x0 + room.x1) / 2, rz = (room.z0 + room.z1) / 2;
      const len = Math.hypot(rx - sx, rz - sz) || 1;
      const [ti, tj] = cell(sx + (rx - sx) / len * 0.7, sz + (rz - sz) / len * 0.7);
      assert.ok(seen[tj * cols + ti], 'variant ' + v + ': the door to ' + door.room + ' is reachable');
    });
  }
});

test('every room exposes reachable surfaces and small valuables for loot', () => {
  for (let v = 0; v < 8; v++) {
    const g = build(makePlan(v, 12, 8, 5.6, 2), 1);
    const d = g.userData;
    const roomsWithAnchors = new Set();
    d.supports.forEach(s => {
      assert.ok(s.room, 'an anchor knows its room');
      assert.ok(s.top > 0.3 && s.top <= 1.2, 'an anchor is within reach: ' + s.top);
      const room = d.rooms.find(r => s.x0 >= r.x0 - 0.05 && s.x1 <= r.x1 + 0.05 &&
        s.z0 >= r.z0 - 0.05 && s.z1 <= r.z1 + 0.05);
      assert.ok(room, 'an anchor lies inside a room');
      roomsWithAnchors.add(s.room);
    });
    d.rooms.forEach(r => assert.ok(roomsWithAnchors.has(r.name),
      'variant ' + v + ': ' + r.name + ' has a surface anchor'));
    assert.ok(d.valuables.length >= 1, 'variant ' + v + ' has something worth taking');
    d.valuables.forEach(val => {
      assert.ok(val.kind && val.name && val.room);
      assert.ok(val.object && val.object.children.length > 0, 'a valuable has its own object');
      const p = val.object.position;
      assert.ok(d.rooms.some(r => p.x >= r.x0 - 0.05 && p.x <= r.x1 + 0.05 &&
        p.z >= r.z0 - 0.05 && p.z <= r.z1 + 0.05), 'a valuable lies inside a room');
    });
  }
});

test('the anchors are stable: the same floor builds the same floor', () => {
  const plan = makePlan(3, 12, 8, 5.6, 2);
  function anchors(g) {
    return JSON.stringify(g.userData.supports.map(s =>
      [s.room, +s.x0.toFixed(3), +s.z0.toFixed(3), +s.x1.toFixed(3), +s.z1.toFixed(3), +s.top.toFixed(3)]));
  }
  assert.strictEqual(anchors(build(plan, 1)), anchors(build(plan, 1)));
});

test('the distant view still draws the floor from its parts', () => {
  let drawn = 0;
  const g = build(makePlan(1, 12, 8, 5.6, 2), 1, () => { drawn++; });
  assert.ok(drawn > 100, 'parts drawn: ' + drawn);
  assert.ok(pieces(g) >= 10, 'furniture placeholders: ' + pieces(g));
  assert.strictEqual(g.userData.rooms.length, 3);
  assert.ok(g.userData.windows.length > 8);
});

test('every house has a bed on its first floor up', () => {
  for (let v = 0; v < 8; v++) {
    for (const w of [8, 10, 12, 14]) {
      const g = build(makePlan(v, w, 8, 5.6, 2), 1);
      const funcs = g.userData.rooms.map(r => r['function']);
      assert.ok(funcs.includes('bedroom') || funcs.includes('child'), v + '/' + w + ': ' + funcs.join(','));
    }
  }
});

test('nothing of a floor reaches the outer wall, where it would show through', () => {
  for (let v = 0; v < 4; v++) {
    build(makePlan(v, 12, 8, 5.6, 2), 1, (x, y, z, w, h, d) => {
      assert.ok(Math.abs(x) + w / 2 < 5.995 && Math.abs(z) + d / 2 < 3.995, 'at ' + [x, y, z, w, d]);
    });
  }
});

test('a floor built in steps for the server is the floor built at once', () => {
  const R = street();
  const plan = R.models.interiors.streetPlan(1, 10, 8, 5);
  const job = R.models.upperRooms.stages(plan, 1);
  let step = job.next(), steps = 0;
  for (; !step.done; step = job.next()) steps++;
  const things = g => g.userData.valuables.map(v => [v.kind, v.object.position.toArray()]);
  assert.ok(steps > 3, 'the town can go on meanwhile: ' + steps);
  assert.deepStrictEqual(things(step.value), things(R.models.upperRooms.build(plan, 1)));
});
