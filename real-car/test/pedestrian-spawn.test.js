'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const window = {};
const context = vm.createContext({ window, get RC() { return window.RC; } });
for (const file of ['data/atmosphere.js', 'pedestrians.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', file), 'utf8'), context);
}
const { pedestrians, data } = window.RC;

/* somebody put where he is not kept is built again every frame */
test('nobody starts where the fog would drop him at once, day or night', () => {
  const air = data.atmosphere;
  const fogs = [air.fog, air.dusk.fog, air.night.fog, air.weather.states.foggy.fog].map(f => f.far);
  for (const fog of fogs) {
    for (let d = 0; d < 500; d++) {
      for (const seen of [true, false]) {
        if (pedestrians.maySpawn(d, seen, fog)) {
          assert.ok(!pedestrians.gone(d, fog), d + ' m in fog ' + fog);
        }
      }
    }
  }
  assert.ok(pedestrians.maySpawn(160, true, air.night.fog.far), 'people still come up ahead at night');
});
