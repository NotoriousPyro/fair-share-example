/* An arrest in a house: the officer comes in by the front door, and the
   house itself is no wall between two people inside it. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
global.THREE = require('../js/vendor/three.min.js');
global.document = { hasFocus: () => true, getElementById: () => null, querySelector: () => null };
require('../js/arrest.js');

const shell = new THREE.Group();
shell.userData.size = { x: 8, y: 6, z: 6 };
shell.updateMatrixWorld(true);
const home = { shell, front: { x: 1, z: 2.6 } };
const walls = [{ x: 4, z: 3, solid: true, inverse: new THREE.Matrix4() }];
const player = new THREE.Vector3(-1, 0, -1);
let upstairs = false;
RC.homes = { active: home, upstairs: () => upstairs };
RC.player = { state: { mode: 'foot', pos: player } };
RC.car = { state: { pos: new THREE.Vector3(30, 0, 30), heading: 0 } };
const officerOutside = new THREE.Vector3(6, 0, -5), officerInside = new THREE.Vector3(-1, 0, 0);

assert.deepEqual(RC.arrest.wallsBetween(home, walls, officerInside, player), [],
  'nothing stands between them in the room');
assert.equal(RC.arrest.wallsBetween(home, walls, officerOutside, player), null,
  'no reaching in from outside');

const r = { foot: true, walls, cruiser: null };
let to = RC.arrest.planIndoors(r, home, officerOutside);
const porch = to.path.curves.findIndex(c => c.v2.z > 3 && Math.abs(c.v2.x - 1) < 0.01);
assert.ok(porch >= 0, 'he goes round to the front door');
assert.ok(to.end.distanceTo(player) < 0.8, 'and up to the player');
upstairs = true;
to = RC.arrest.planIndoors(r, home, officerOutside);
assert.ok(Math.abs(to.end.x - 1) < 0.01 && to.end.z < 2.6, 'with him upstairs, as far as the hall');
console.log('An arrest reaches into the house by its door.');
