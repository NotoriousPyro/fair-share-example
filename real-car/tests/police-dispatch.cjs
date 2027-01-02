require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
require('../js/data/map-graph.js');
require('../js/police-dispatch.js');

const graph = RC.data.graph, dispatch = RC.policeDispatch;
/* seconds until the first car leaves, and from where */
function send(scene, stars, player = scene) {
  dispatch.reset();
  dispatch.order(1, stars, 0);
  let from = null, at = 0;
  const world = { graph, scene, player, seen: () => false, spawn: id => (from = graph.nodes[id], true) };
  for (; !from && at < 30; at += 0.5) dispatch.update(at, world);
  return { from, at };
}
const scene = graph.nodes.C33;
const one = send(scene, 1), three = send(scene, 3);
assert.ok(one.at >= 6, 'a patrol takes a while to set out');
assert.ok(three.at < one.at, 'serious calls are answered quicker');
assert.ok(Math.hypot(one.from.x - scene.x, one.from.z - scene.z) >= 150, 'never beside the scene');
/* he has moved on: still not beside him */
const other = send(scene, 1, one.from);
assert.ok(Math.hypot(other.from.x - one.from.x, other.from.z - one.from.z) >= 150);

/* a replacement cannot keep coming from the nearest post */
dispatch.reset();
dispatch.order(3, 3, 0);
const used = [];
for (let t = 0; t < 20; t += 0.5) {
  dispatch.update(t, { graph, scene, player: scene, seen: () => false, spawn: id => used.push(id) });
}
assert.equal(used.length, 3);
assert.equal(used[0], used[1]);
assert.notEqual(used[2], used[0]);
assert.equal(dispatch.pending(), 0);

dispatch.order(3, 2, 0);
dispatch.trim(1);
assert.equal(dispatch.pending(), 1);
/* after somebody on foot: stay on the roads across town, leave them for a
   straight run only from close by or from the road beside him */
const walker = { x: -450, z: -450 }, road = { dist: 50, point: { x: -400, z: -450 } };
const leaves = (car, on = road) => dispatch.leaveRoad(car, walker, on, 4, 40, 45);
assert.equal(leaves({ x: -150, z: -450 }), false, 'not straight through town');
assert.equal(leaves({ x: -400, z: -430 }), true, 'from the road beside him');
assert.equal(leaves({ x: -450, z: -410 }), true, 'close by');
assert.equal(leaves({ x: -400, z: -450 }, { dist: 2, point: road.point }), false, 'he is on the pavement, 50 m on');
console.log('Patrols leave remote posts after a delay, sooner when it is serious.');
