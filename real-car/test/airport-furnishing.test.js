/* node --test real-car/test/ — the airport terminal and control tower
 * keep their exterior profile, and the fitted hall and cabin hang inside
 * with bounds a walker can use: the way from the west door to the south
 * gate stays clear of furniture, and the cabin keeps its middle clear
 * for the opening up the shaft. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the airport modules, as the page loads them (no civic-detail here:
 * the see-through wrapper must no-op without it) */
const window = { RC: {} };
vm.createContext(Object.assign(window, { window, console }));
for (const name of ['vendor/three.min', 'models/airport',
  'models/terminal-fittings', 'models/tower-cabin']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', name + '.js'), 'utf8'), window);
}
const RC = window.RC;
const THREE = window.THREE;
/* objects built inside the vm carry its prototypes: compare by value */
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* a walker of half-width 0.2 over the hall, in 10 cm steps */
function reaches(boxes, from, want, bounds) {
  const R = 0.2, S = 0.1;
  const free = (x, z) => !boxes.some(b => x > b.x0 - R && x < b.x1 + R && z > b.z0 - R && z < b.z1 + R);
  const key = (i, j) => i + ',' + j, seen = new Set(), todo = [[Math.round(from.x / S), Math.round(from.z / S)]];
  while (todo.length) {
    const [i, j] = todo.pop(), x = i * S, z = j * S;
    if (seen.has(key(i, j)) || x < bounds.x0 || x > bounds.x1 || z < bounds.z0 || z > bounds.z1 || !free(x, z)) continue;
    if (want(x, z)) return true;
    seen.add(key(i, j));
    todo.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]);
  }
  return false;
}

function meshesOf(root) {
  const list = [];
  root.traverse(o => { if (o.isMesh) list.push(o); });
  return list;
}

test('the terminal keeps its exterior profile and metadata', () => {
  const t = RC.models.airport.terminal();
  assert.ok(same(t.userData.size, { x: 20, z: 15, height: 6 }));
  assert.strictEqual(t.userData.doorSide, '-x');
  assert.ok(same(t.userData.canopy, { side: '-x', depth: 2.2 }));
  assert.ok(same(t.userData.overhang, { roof: 0.3, y: 0.8 }));
  assert.strictEqual(t.name, 'airport-terminal');
  /* the beacon-side exterior of the tower is untouched too */
  const tw = RC.models.airport.controlTower();
  assert.ok(same(tw.userData.size, { x: 6, z: 6, height: 12 }));
  assert.ok(same(tw.userData.overhang, { cab: 0.2, roof: 0.5, y: 1.66 }));
  assert.strictEqual(tw.userData.doorSide, '-x');
  const beacon = meshesOf(tw).some(m => m.material.emissive &&
    m.material.emissive.getHexString() === 'ff2a1a');
  assert.ok(beacon, 'the red beacon still burns');
});

test('the terminal glazing is real openings with transparent panes', () => {
  const t = RC.models.airport.terminal();
  const glass = meshesOf(t).filter(m => m.name === 'window-glass');
  assert.ok(glass.length >= 1, 'real pane meshes exist');
  for (const m of glass) {
    assert.ok(m.material.transparent, 'panes are transparent');
    assert.ok(m.geometry.attributes.uv, 'panes carry UVs for building-damage');
    assert.strictEqual(m.geometry.attributes.position.count % 6, 0, 'six vertices a pane');
  }
  /* no painted facade left: no tiling window texture on any wall */
  for (const m of meshesOf(t)) {
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      assert.ok(!(mat.map && mat.map.wrapS === THREE.RepeatWrapping),
        'no painted window grid left on ' + (m.name || 'wall'));
    }
  }
});

test('the fitted hall hangs inside with bounds and a clear way through', () => {
  const t = RC.models.airport.terminal();
  const f = t.userData.fittings;
  assert.ok(f, 'fittings bounds are published');
  assert.ok(f.colliders.length >= 6, 'desks and seating have bounds');
  assert.strictEqual(f.route.length, 2);
  assert.ok(same(f.gate, { side: '+z', x: -5.0, w: 2.4 }));
  assert.ok(same(f.door, { side: '-x', z: 0, w: 2.4 }));
  /* every bound sits inside the shell */
  for (const c of f.colliders) {
    assert.ok(c.x0 >= -9.7 && c.x1 <= 9.7 && c.z0 >= -7.2 && c.z1 <= 7.2,
      'furniture inside the walls: ' + JSON.stringify(c));
  }
  /* a walker gets from the west door to the south gate, furniture apart */
  const bounds = { x0: -9.7, x1: 9.7, z0: -7.2, z1: 7.2 };
  assert.ok(reaches(f.colliders, { x: -9.4, z: 0 },
    (x, z) => x > -6.0 && x < -4.0 && z > 6.4, bounds),
    'no clear way from the west door to the south gate');
  /* and the route rectangles themselves stay clear of furniture */
  for (const r of f.route) {
    for (const c of f.colliders) {
      assert.ok(!(c.x1 > r.x0 && c.x0 < r.x1 && c.z1 > r.z0 && c.z0 < r.z1),
        'furniture in the route: ' + JSON.stringify(c));
    }
  }
});

test('the cabin hangs in the cab, clear of the glass and the shaft opening', () => {
  const tw = RC.models.airport.controlTower();
  const cab = tw.userData.cabin;
  assert.ok(cab, 'cabin bounds are published');
  assert.ok(cab.colliders.length >= 4, 'console, wings and chair have bounds');
  assert.ok(same(cab.shaftOpening, { x: 0, z: 0, r: 1.4 }));
  assert.strictEqual(cab.floorY, 9.25);
  for (const c of cab.colliders) {
    for (const x of [c.x0, c.x1]) {
      for (const z of [c.z0, c.z1]) {
        const r = Math.hypot(x, z);
        assert.ok(r <= 3.2, 'furniture inside the glass ring: r=' + r.toFixed(2));
        assert.ok(r >= cab.shaftOpening.r, 'furniture clear of the shaft opening: r=' + r.toFixed(2));
      }
    }
  }
  /* the cab glass is clear enough to see the cabin through */
  const glass = meshesOf(tw).filter(m => m.material.transparent && m.material.opacity < 0.65);
  assert.ok(glass.length >= 1, 'the cab glass is see-through');
});

test('the fittings batch small parts into few draw calls', () => {
  const t = RC.models.airport.terminal();
  assert.ok(meshesOf(t).length <= 25, 'terminal stays cheap: ' + meshesOf(t).length + ' meshes');
  const tw = RC.models.airport.controlTower();
  assert.ok(meshesOf(tw).length <= 25, 'tower stays cheap: ' + meshesOf(tw).length + ' meshes');
});
