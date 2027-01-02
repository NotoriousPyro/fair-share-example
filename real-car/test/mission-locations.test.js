/* node --test — the map's missions: what is listed, places shared, and a
 * look that starts nothing. */
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function load(story, fare) {
  const RC = {
    missions: { listed: () => story },
    jobs: { active: null, pickup: () => fare },
    ambulanceJobs: {},
    data: { pois: { shop: { x: 10, z: 0 }, hospital: { x: 500, z: 0 } } }
  };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/mission-locations.js', 'utf8'), { window: { RC }, RC });
  return RC.missionLocations;
}
const quest = (id, place) => ({ id, place, title: id, status: 'Available' });

test('missions are listed where they start, with the jobs once the story allows', () => {
  const before = load({ jobs: false, missions: [quest('hospitalDrive', 'hospital')] }, { x: 1, z: 2 });
  assert.deepStrictEqual(Array.from(before.list(), m => [m.id, m.x]), [['hospitalDrive', 500]]);
  const after = load({ jobs: true, missions: [quest('run', 'shop'), quest('key', 'shop')] },
    { x: 1, z: 2, name: 'Kim' });
  assert.deepStrictEqual(Array.from(after.list(), m => m.id), ['run', 'key', 'ambulanceCalls', 'taxiFare']);
});

test('missions at one place share a symbol, and picking it tells the listener', () => {
  const locations = load({ jobs: true, missions: [quest('run', 'shop'), quest('key', 'shop')] }, null);
  const groups = locations.group(locations.list(), m => ({ x: m.x, y: m.z }), 24);
  assert.deepStrictEqual(Array.from(groups, g => g.missions.length), [2, 1]);
  let heard;
  locations.onSelect(ids => { heard = ids; });
  locations.select(['run', 'key']);
  assert.deepStrictEqual(heard, ['run', 'key']);
});
