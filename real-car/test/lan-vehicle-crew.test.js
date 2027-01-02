/* node --test — friends see a town vehicle's people as the host does. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../js/lan/vehicle-crew.js'), 'utf8');

function end(role, send) {
  const on = {}, specs = {}, watched = [];
  const RC = {
    lan: { role, send, define: (type, spec) => { specs[type] = spec; },
      on: (type, fn) => { on[type] = fn; } },
    lanPopulation: { netId: v => v.net },
    traffic: { vehicles: [] },
    models: { vehicleCrew: { vacate: place => { place.userData.gone = true; } } },
    vehicleCabins: { board() {} },
    driverExtraction: { watch: (mesh, side) => watched.push([mesh, side]) }
  };
  vm.runInNewContext(source, { window: { RC }, RC });
  RC.lanVehicleCrew.init();
  return { RC, watched, crew: RC.lanVehicleCrew,
    take: (d, from) => on.pull(specs.pull.valid(d), from) };
}

const truck = (variant = 0) => ({ net: 7, mesh: { crew: [0, 1].map(i =>
  ({ userData: { variant: variant ^ i, gone: false } })) } });
const seen = v => v.mesh.crew.map(p => [p.userData.variant, p.userData.gone]);

test('a friend’s copy wears the host’s clothes and has the same seats filled', () => {
  const host = end('host'), guest = end('guest');
  const theirs = truck(1), copy = truck(0);
  guest.crew.dress(copy, host.crew.bits(theirs.mesh));
  assert.deepStrictEqual(seen(copy), seen(theirs));
  theirs.mesh.crew[0].userData.gone = true;
  const late = truck(0);
  guest.crew.dress(late, host.crew.bits(theirs.mesh));
  assert.deepStrictEqual(seen(late), seen(theirs), 'who comes later finds the driver gone');
});

test('the pull is told once and played once, before the news of empty seats', () => {
  const sent = [];
  const host = end('host', (type, data) => sent.push(data)), guest = end('guest');
  const theirs = truck(), copy = truck();
  guest.RC.traffic.vehicles.push(copy);
  host.crew.pulled(theirs, -1);
  guest.take(sent[0], 1);
  guest.take(sent[0], 1);
  assert.deepStrictEqual(guest.watched, [[copy.mesh, -1]]);
  theirs.mesh.crew.forEach(p => { p.userData.gone = true; });
  guest.crew.dress(copy, host.crew.bits(theirs.mesh));
  assert.deepStrictEqual(seen(copy).map(s => s[1]), [false, false], 'they are left to climb out');
});

test('only the host’s word counts', () => {
  const guest = end('guest');
  guest.RC.traffic.vehicles.push(truck());
  guest.take([7, 1], 3);
  assert.strictEqual(guest.watched.length, 0);
});
