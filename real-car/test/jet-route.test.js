/* node --test real-car/test/ — the satnav takes him off the road to the jet:
 * along the painted line to the ladder, and no less far. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

const pos = { x: 0, z: 100 };
const car = { pos, heading: Math.PI, speed: 0 };
const window = { RC: {} };
const RC = window.RC;
Object.assign(RC, {
  data: { pois: {} }, car: { state: car }, core: { scene: { getObjectByName: () => ({ children: [] }) } },
  world: { roadSegments: [], nearestRoad: p => ({ dist: Math.abs(p.x), class: 'street' }),
    graph: { nodes: { A: { x: 0, z: 0 }, B: { x: 0, z: 400 } },
      edges: [{ a: 'A', b: 'B', class: 'street' }] } },
  roads: { widths: { street: 12 } },
  /* as minimap3d.js lists it */
  minimap3d: { destinations: () => [{ id: 'jet', name: 'Fighter jet', x: -97.3, z: 457.4,
    approach: { x: 4, z: 400 }, lane: [{ x: -8, z: 430 }, { x: -8, z: 463 }, { x: -94, z: 463 },
      { x: -95.5, z: 457.4 }, { x: -97.3, z: 457.4 }],
    around: { x0: -104.5, x1: -93.5, z0: 448, z1: 462, door: { x: -92.5, z: 457.4 } } }] }
});
/* where he is, as satnav-position.js tells it */
RC.satnavPosition = { state: () => RC.player && RC.player.state.mode === 'foot' ? RC.player.state : car };
vm.runInNewContext(fs.readFileSync(__dirname + '/../js/satnav.js', 'utf8'), { window, RC });

const at = p => [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10];

test('the way goes on from the road to the ladder', () => {
  const route = RC.satnav.route({ x: 0, z: 100 }, 'jet');
  assert.ok(route.ok, route.reason);
  assert.deepStrictEqual(at(route.points[route.points.length - 1]), [-97.3, 457.4]);
  assert.deepStrictEqual(Array.from(route.manoeuvres, m => m.type), ['right', 'arrive']);
});

test('part way in, only the rest is left; arrived is within reach of the ladder', () => {
  const rest = RC.satnav.route({ x: -50, z: 464 }, 'jet');
  assert.deepStrictEqual(at(rest.points[0]), [-50, 463]);
  assert.ok(rest.length < 55, String(rest.length));

  RC.satnav.start('jet');
  Object.assign(pos, { x: -88, z: 463 });
  car.heading = Math.PI / 2;
  RC.satnav.update(0.1);
  assert.strictEqual(RC.satnav.state.status, 'driving', '11 m short');
  /* on foot */
  RC.player = { state: { mode: 'foot', pos: { x: -96, z: 457.4 } } };
  RC.satnav.update(0.1);
  assert.strictEqual(RC.satnav.state.status, 'arrived');
  delete RC.player;
});

test('from beside the jet it is a few steps round it, not back out to the road', () => {
  for (const [x, z] of [[-99, 440], [-99, 472], [-110, 455], [-85, 450]]) {
    const route = RC.satnav.route({ x, z }, 'jet');
    assert.ok(route.length < 45, x + ',' + z + ' is sent ' + route.length + ' m');
    assert.deepStrictEqual(at(route.points[route.points.length - 1]), [-97.3, 457.4]);
    /* never through the fuselage */
    for (let i = 1; i < route.points.length; i++) {
      for (let t = 0; t <= 1; t += 0.02) {
        const a = route.points[i - 1], b = route.points[i];
        const px = a.x + (b.x - a.x) * t, pz = a.z + (b.z - a.z) * t;
        assert.ok(!(px > -100 && px < -98.2 && pz > 448.5 && pz < 461.5), 'through the jet from ' + x + ',' + z);
      }
    }
  }
});

test('the stand is still listed when the jet is not on it, and says so', () => {
  const window = {};
  window.window = window;
  const context = vm.createContext(window);
  context.THREE = require('../js/vendor/three.min.js');
  const home = { x: -99, y: 0, z: 455 }, position = Object.assign({}, home);
  const jet = { home, burnt: null, mesh: { position, userData: { jet: true } } };
  context.RC = { data: { pois: { airport: { x: 4, z: 400 } } },
    models: { fighterJet: { stand: { x: -97.3, z: 457.4, lane: [] } } },
    core: { scene: { getObjectByName: () => ({ traverse() {} }) } },
    armyBunker: { place: () => null }, weapons: null, flight: { crafts: () => [jet] },
    roads: { widths: {} }, world: { roadSegments: [], graph: { nodes: {}, edges: [] } } };
  vm.runInContext(fs.readFileSync(__dirname + '/../js/minimap3d.js', 'utf8'), context);
  const name = () => context.RC.minimap3d.destinations().find(p => p.id === 'jet').name;
  assert.strictEqual(name(), 'Fighter jet');
  position.x = 60;
  assert.strictEqual(name(), 'Fighter jet stand (jet away)');
  jet.burnt = {};
  assert.strictEqual(name(), 'Fighter jet stand (jet wrecked)');
});
