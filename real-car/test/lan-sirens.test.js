/* node --test real-car/test/ — a friend's siren and horn are heard. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

test('a friend\'s siren gets a voice, and a horn goes to the others', () => {
  const sent = [], blasts = [];
  const friend = { name: 'ambulance', position: { x: 20, z: 0 }, userData: { sirenActive: true } };
  const RC = {
    lan: { id: 1, send: (type, d) => sent.push([type, d]) },
    lanVehicles: { meshes: fn => fn(friend) },
    app: { getState: () => 'play' },
    player: { state: { mode: 'driving' } },
    car: { state: { pos: { x: 0, z: 0 }, heading: 0 } },
    synth: { siren: () => ({ setPosition() {}, stop() {} }), horn() {},
      trafficHorn: (d, relX) => blasts.push([d, relX]) }
  };
  const window = { RC, addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/audio.js', 'utf8'), { window, RC,
    document: { addEventListener() {} }, setInterval: () => 1, clearInterval() {}, WeakMap });
  RC.audio.siren();
  const voices = JSON.stringify(RC.audio.sirenInfo());
  assert.ok(/ambulance/.test(voices), voices);
  RC.audio.horn(true);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sent)), [['horn', [0, 0]]]);
  RC.audio.horn(false);
  RC.audio.farHorn(30, 0);
  assert.deepStrictEqual(blasts, [[30, 30]]);
  /* riding along, the ears are in the friend's car, not in the parked one */
  RC.player.state.mode = 'passenger';
  RC.lanVehicles.dials = () => ({ pos: { x: 30, z: 40 }, heading: 0 });
  RC.audio.farHorn(30, 0);
  assert.deepStrictEqual(blasts.pop(), [40, 0]);
});
