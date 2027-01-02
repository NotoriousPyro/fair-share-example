'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');

/* At 320 px the two button columns and the satnav share the bottom row. */
test('the narrowest phones get slimmer flight buttons', () => {
  const js = fs.readFileSync(__dirname + '/../js/flight.js', 'utf8');
  assert.match(js, /@media \(max-width:359px\) \{ \.fly-pad button \{ min-width:48px/);
  assert.match(js, /\.fly-pad \+ \.fly-pad \{ right:106px !important \} \}/);
});

/* A full-width title centred itself under the health value on the open map. */
test('the opened map keeps its title clear of the health value', () => {
  const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
  const rule = css.match(/\n\.minimap button\.minimap-title \{[^}]*\}/)[0];
  assert.doesNotMatch(rule, /\bwidth:/);
});
