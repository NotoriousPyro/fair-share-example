'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const window = {};
const context = vm.createContext({ window, get RC() { return window.RC; } });
for (const file of ['data/atmosphere.js', 'pedestrians.js']) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'), context);
}
const { pedestrians, data } = window.RC;

/* somebody put where he is not kept is built again every frame */
test('nobody starts where the fog would drop him at once, day or night', () => {
  const air = data.atmosphere;
  const fogs = [420, ...Object.values(air.weather.kinds).filter(k => k.fog).map(k => k.fog.far)];
  for (const fog of fogs) {
    for (let d = 0; d < 500; d++) {
      for (const seen of [true, false]) {
        if (pedestrians.maySpawn(d, seen, fog)) {
          assert.ok(!pedestrians.gone(d, fog), d + ' m in fog ' + fog);
        }
      }
    }
  }
  assert.ok(pedestrians.maySpawn(160, true, air.weather.kinds.fog.fog.far + 40), 'people still come up ahead at night');
});
