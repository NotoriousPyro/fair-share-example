/* Porch posts of the homes. Run: node --test (from real-car/). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

const context = { console };
context.window = context.self = context;
vm.createContext(context);
['js/vendor/three.min.js', 'js/models/buildings.js', 'js/models/structural-parts.js'].forEach(function (file) {
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
});
const { structuralParts: parts, models } = context.RC;

function home(kind) {
  const plan = models.buildings.homePlans[kind];
  return { name: 'home', userData: { kind, plan, floorY: plan.floorY } };
}

test('no farmhouse post stands inside what stops a car', function () {
  const farm = home('farmhouse');
  const walls = parts.walls(farm);
  assert.strictEqual(walls.length, 2);
  for (const post of parts.posts(farm)) {
    for (const box of walls) {
      assert.ok(Math.abs(post.x - box.x) > box.hx || Math.abs(post.z - box.z) > box.hz,
        'post at ' + post.x + ' is covered');
    }
  }
});

test('the other homes keep their one box', function () {
  for (const kind of ['cottage', 'bungalow', 'ranch']) assert.strictEqual(parts.walls(home(kind)), null);
});

test('every home has posts that can break, brick piers the hardest', function () {
  const strength = (kind) => parts.posts(home(kind))[0].joules;
  for (const kind of ['cottage', 'farmhouse', 'ranch', 'bungalow']) assert.ok(strength(kind) > 0, kind);
  assert.ok(strength('bungalow') > 2 * strength('cottage'));
});
