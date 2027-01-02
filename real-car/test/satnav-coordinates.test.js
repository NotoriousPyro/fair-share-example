/* node --test real-car/test/ — typed coordinates, and the way to a spot that
 * has a fence between it and the road. */
const test = require('./helpers/test.js');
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

test('two routes run side by side, each planned anew on its own', () => {
  const pos = { x: -150, z: 0 };
  const car = { pos, heading: -Math.PI / 2, speed: 0 };
  const RC = load('js/satnav.js', {
    car: { state: car }, satnavPosition: { state: () => car }, core: { scene: { getObjectByName: () => ({ children: [] }) } },
    world: { roadSegments: [], nearestRoad: p => ({ dist: Math.abs(p.z), class: 'street' }),
      graph: { nodes: { A: { x: -200, z: 0 }, B: { x: 200, z: 0 } },
        edges: [{ a: 'A', b: 'B', class: 'street' }] } },
    roads: { widths: { street: 12 } }
  });
  const own = RC.satnav, mission = RC.satnav.mission;
  own.start({ x: 100, z: 0 });
  mission.start({ x: -10, z: 0, radius: 6, mission: 'clinic' });
  pos.x = -60;
  own.update(0.1);
  assert.strictEqual(own.state.status, 'driving');
  assert.ok(Math.abs(own.state.progress - 90) < 1 && Math.abs(mission.state.progress - 90) < 1);
  pos.x = -10;
  own.update(0.1);
  assert.strictEqual(mission.state.status, 'arrived', 'one update moves both');
  assert.strictEqual(own.state.status, 'driving');
  own.stop();
  assert.strictEqual(mission.state.target.mission, 'clinic');
});

test('a street both routes share shows both colours', () => {
  const route = { points: [{ x: 0, z: 0, at: 0 }, { x: 100, z: 0, at: 100 }], length: 100, manoeuvres: [], gap: 0 };
  const live = () => ({ status: 'driving', route, progress: 0, target: { x: 100, z: 0 } });
  const own = live(), mission = live();
  const RC = load('js/satnav-route-layer.js', {
    satnav: { state: own, mission: { state: mission } }, satnavPosition: { here: () => null },
    missionGuide: { guided: () => ({ state: own }) }
  });
  const strokes = [];
  let dash = [];
  const ctx = new Proxy({ setLineDash: d => { dash = d; },
    stroke() { strokes.push([this.strokeStyle, dash.length > 0]); } },
  { get: (t, k) => k in t ? t[k] : () => {} });
  const map = { width: 200, height: 200, project: p => ({ x: p.x, y: p.z }) };
  const colours = () => strokes.filter(s => s[0] === '#b388ff' || s[0] === '#1769ff');
  RC.satnavRoute.drawAll(ctx, map);
  assert.deepStrictEqual(colours(), [['#b388ff', false], ['#1769ff', false], ['#b388ff', true]],
    'violet, his blue over it, violet dashes over the blue');
  strokes.length = 0;
  own.status = 'idle';
  RC.satnavRoute.drawAll(ctx, map);
  assert.deepStrictEqual(colours(), [['#b388ff', false]], 'the mission alone is solid');
});
