/* node --test real-car/test/ — a passenger keeps the outside view. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');

test('the camera key does nothing for a passenger, and works for a driver', () => {
  const app = fs.readFileSync(__dirname + '/../js/app.js', 'utf8');
  const toggle = app.match(/function toggleCamera\([\s\S]*?\n  }\n/)[0];
  const set = [];
  const ps = { mode: 'passenger' };
  const RC = { player: { state: ps }, camera: { getMode: () => 'chase', setMode: m => set.push(m), snap() {} },
    save: { save() {} }, car: { state: {} } };
  const press = new Function('RC', 'var save = {}, state = "play";' + toggle + 'toggleCamera();');
  press(RC);
  assert.deepStrictEqual(set, []);
  ps.mode = 'driving';
  press(RC);
  assert.deepStrictEqual(set, ['cockpit']);
});
