/* node --test real-car/test/ — placing in batches: everything once and in
 * order, quick jobs together, slow ones with the page let in between; and
 * each kind of address is made known the way it always was. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(file, RC) {
  let time = 0;
  const window = { RC: RC || {} };
  const game = { window, RC: window.RC, performance: { now: () => time } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/world', file), 'utf8'), game);
  return { RC: window.RC, pass: ms => { time += ms; } };
}

test('jobs run once and in order, and only a full batch yields', () => {
  const { RC, pass } = load('placement-work.js');
  const done = [], at = [];
  const jobs = ms => Array.from({ length: 10 }, (_, i) => () => { done.push(i); pass(ms); });
  for (const step of RC.placementWork.run(jobs(1))) at.push(step);
  assert.deepStrictEqual(at, [], 'quick ones wait for no frame');
  done.length = 0;
  for (const step of RC.placementWork.run(jobs(RC.placementWork.SLICE / 3 + 1))) at.push([step.done, step.total]);
  assert.deepStrictEqual(done, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.strictEqual(JSON.stringify(at), '[[3,10],[6,10],[9,10]]');
});

test('each address is made known under the same name', () => {
  const seen = [];
  const { RC } = load('building-placements.js', {
    homes: { add: (id, kind) => seen.push([id, kind]) },
    shopAccess: { register: id => seen.push([id]) },
    buildingAccess: { register: model => seen.push([model]) }
  });
  const known = (p, data) => RC.buildingPlacements.register(p, { userData: data || {} });
  known({ model: 'buildings.home', x: 1, z: 2, variant: 'flat' });
  known({ model: 'buildings.house', x: 3, z: 4 }, { plan: { kind: 'cottage' } });
  known({ model: 'buildings.frontage', x: 5, z: 6 });
  known({ model: 'buildings.blueHouse', x: 7, z: 8 });
  known({ model: 'airport.terminal', x: 30, z: 400 });
  assert.deepStrictEqual(seen, [['1,2', 'flat'], ['3,4', 'cottage'], ['shop 5,6'],
    ['buildings.blueHouse'], ['airport.terminal']]);
});
