/* node --test real-car/test/ — every building the town places has a way in:
 * a new kind of building that nothing opens fails here. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* these have doors and floors of their own, and their own tests */
const OWN_WAY_IN = ['buildings.hospital', 'bank.create'];

function town() {
  const context = vm.createContext({ console });
  context.window = context;
  const provided = new Set();
  context.RC = { models: { buildings: {} },
    /* what the room modules say they can open */
    buildingAccess: { provide: model => provided.add(model), provided } };
  const run = name => loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  ['world/building-placements', 'models/legacy-shop-rooms', 'models/clinic-rooms', 'models/station-rooms',
    'models/airport-rooms', 'models/motor-trade-rooms', 'models/blue-house-interior'].forEach(run);
  ['data/map-graph', 'data/missions', 'data/parkedCars', 'data/placements', 'data/pois',
    'data/ambulance-calls', 'data/gang-territories', 'data/crew-encounters',
    'world/city-lots', 'world/outer-suburb', 'world/residential-infill', 'models/neighbourhood-houses'].forEach(run);
  return context.RC;
}

test('every placed building is registered with a door', () => {
  const RC = town();
  const opened = new Set(), provided = RC.buildingAccess.provided;
  let model;
  assert.ok(RC.data.placements.length);
  const landmarks = [...fs.readFileSync(`${__dirname}/../js/world/placement.js`, 'utf8')
    .matchAll(/landmark\('([\w.]+)'/g)].map(m => ({ model: m[1] }));
  assert.ok(landmarks.length);
  const buildings = RC.data.placements.filter(p => !p.model.startsWith('nature.')).concat(landmarks);
  RC.homes = { add: () => opened.add(model) };
  RC.shopAccess = { register: () => opened.add(model) };
  for (const p of buildings) {
    model = p.model;
    opened.clear();     /* each address by itself, not its model once */
    /* a house from these models comes with its floor plan */
    RC.buildingAccess.register = name => provided.has(name) && opened.add(name);
    RC.buildingPlacements.register(p, { userData: { plan: { kind: 'street' } } });
    assert.ok(opened.has(p.model) || OWN_WAY_IN.includes(p.model), `${p.model} at ${p.x},${p.z} is a closed shell`);
  }
});
