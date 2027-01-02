'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const game = { console };
game.window = game.self = game;
vm.createContext(game);
for (const name of ['vendor/three.min', 'models/exposed-room']) {
  loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), game);
}

/* The bay at x > 0 is down, so the one beside it shows its torn jambs. */
function breach(boards) {
  const bays = [{ x0: -5, x1: 0, z0: -4, z1: 4, i: 0, j: 0 },
    { x0: 0, x1: 5, z0: -4, z1: 4, i: 1, j: 0, fallen: true }];
  return game.RC.models.exposedRoom.create({ bays, brick: '#9a5a46', boards, base: 0.3, top: 5, real: true,
    next: (bay, side) => bay === bays[0] && side[0] === 'x1' ? bays[1] : bay === bays[1] && side[0] === 'x0' ? bays[0] : null });
}

/* faces lit sideways, as the painted outside of a wall is */
function paintedFaces(mesh) {
  const n = mesh.geometry.attributes.normal;
  let found = 0;
  for (let i = 0; i < n.count; i++) if (Math.abs(n.getY(i)) < 0.5) found++;
  return found;
}

test('a broken board wall shows painted boards, a brick wall does not', () => {
  assert.ok(paintedFaces(breach('#a1a895')) > 0);
  assert.strictEqual(paintedFaces(breach(null)), 0);
});
