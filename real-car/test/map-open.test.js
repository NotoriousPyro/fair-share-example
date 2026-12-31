'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');

test('the opened map is not covered by hints or side buttons', () => {
  const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
  const rule = css.match(/body\.map-open :is\(([^)]*)\) \{ visibility: hidden !important; \}/);
  assert.ok(rule);
  for (const id of ['#launcher-line', '.shop-msg', '#player-enter-exit', '#btn-fire']) {
    assert.ok(rule[1].includes(id), id);
  }
});

test('a tap anywhere on the opened map stays off the pedals under it', () => {
  const css = fs.readFileSync(__dirname + '/../css/style.css', 'utf8');
  assert.match(css, /body\.map-open \.minimap \{ pointer-events: auto; \}/);
});
