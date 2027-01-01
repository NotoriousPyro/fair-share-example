/* node --test real-car/test/ — typed coordinates, and the way to a spot that
 * has a fence between it and the road. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');

function load(file, RC) {
  vm.runInNewContext(fs.readFileSync(__dirname + '/../' + file, 'utf8'), { window: { RC }, RC });
  return RC;
}

test('X and Z are read as people write them', () => {
  const parse = load('js/satnav-coordinates.js', { satnav: { edge: 580 } }).satnavCoordinates.parse;
  const is = (text, x, z) => assert.deepStrictEqual({ ...parse(text) }, { x, z }, text);
  is('-99, 455', -99, 455);
  is('X \u221299 Z 455', -99, 455);
  is('x=-99.5; z=0', -99.5, 0);
  is('Z 455 X -99', -99, 455);
  is('  0 0 ', 0, 0);
  for (const bad of ['', '12', '1,2,3', 'X 5', 'here', '581, 0', '0, -600']) assert.ok(parse(bad).error, bad);
});

test('a spot behind a fence is reached round its end, not through it', () => {
  /* one street along z = 0, a 60 m fence beside it, the spot behind that */
  const fence = { name: 'fence', userData: { size: { x: 60, z: 0.2 } }, position: { x: 0, z: 30 }, rotation: { y: 0 } };
  const RC = load('js/satnav.js', {
    core: { scene: { getObjectByName: () => ({ children: [fence] }) } },
    world: { roadSegments: [], graph: { nodes: { A: { x: -200, z: 0 }, B: { x: 200, z: 0 } },
      edges: [{ a: 'A', b: 'B', class: 'street' }] } },
    roads: { widths: { street: 12 } }
  });
  const route = RC.satnav.route({ x: -150, z: 0 }, { x: 0, z: 100 });
  assert.ok(route.ok, route.reason);
  const leg = route.leg;
  assert.deepStrictEqual({ ...leg[leg.length - 1] }, { x: 0, z: 100 }, 'to the spot itself');
  for (let i = 1; i < leg.length; i++) {
    const a = leg[i - 1], b = leg[i], t = (30 - a.z) / (b.z - a.z);
    if (t >= 0 && t <= 1) assert.ok(Math.abs(a.x + (b.x - a.x) * t) >= 30, 'through the fence');
  }
});

test('off the road, the side of the spot is seen from where he faces', () => {
  const pos = { x: -150, z: 0 };
  const car = { pos, heading: -Math.PI / 2, speed: 0 };
  const RC = load('js/satnav.js', {
    car: { state: car }, satnavPosition: { state: () => car }, core: { scene: { getObjectByName: () => ({ children: [] }) } },
    world: { roadSegments: [], nearestRoad: p => ({ dist: Math.abs(p.z), class: 'street' }),
      graph: { nodes: { A: { x: -200, z: 0 }, B: { x: 200, z: 0 } },
        edges: [{ a: 'A', b: 'B', class: 'street' }] } },
    roads: { widths: { street: 12 } }
  });
  const side = (x, z, heading) => {
    Object.assign(pos, { x, z });
    car.heading = heading;
    RC.satnav.update(0.1);
    return RC.satnav.state.next.side;
  };
  RC.satnav.start({ x: 0, z: 100 });
  side(0, 0, -Math.PI / 2);
  assert.strictEqual(side(0, 30, Math.PI), 'ahead');
  assert.strictEqual(side(0, 30, -Math.PI / 2), 'right');
  assert.strictEqual(side(0, 30, Math.PI / 2), 'left');
});
