/* A rotor strike that hurts a building without bringing a bay down must
   leave it solid. It used to throw from every look at the solids, which
   stopped the flight update and hung the helicopter in the air. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const loadScript = require('../test/helpers/load-script.js');

const game = { console: { log: console.log, warn() {}, error() {} }, performance: { now: () => 0 } };
game.window = game.self = game;
vm.createContext(game);
['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
  'models/rubble-support', 'models/wall-courses', 'models/fractured-wall', 'models/exposed-room', 'models/interior-damage', 'models/roof-debris', 'rotor-strike', 'world/building-registry', 'models/support-motion', 'building-damage', 'data/transmissions', 'transmission', 'car']
  .forEach(name => loadScript(game, path.join(__dirname, '../js', name + '.js')));
const { THREE, RC } = game;

const scene = new THREE.Scene(), world = new THREE.Group(), hangar = RC.models.buildings.airportHangar();
world.name = 'world';
hangar.position.set(-55, 0, 435);
world.add(hangar);
scene.add(world);
RC.core = { scene };
RC.car.init(scene);
const solids = () => RC.car.solidsNear(-55, 435, 30);
/* the hangar's drawn levels repeat one box, so compare the boxes, not the count */
const boxes = list => [...new Set(list.map(o => [o.x, o.z, o.hx, o.hz].join()))];
const whole = boxes(solids());
assert.equal(whole.length, 1);

/* rotor blows along the roof, frame by frame, until a bay is gone */
const bayDown = () => (RC.buildingDamage.snapshot(hangar) || { bays: [] }).bays
  .some(bay => bay.top === 0);
let hurtOnly = false;
for (let z = 444; z >= 426; z -= 3) for (let x = -66; x <= -44; x += 2) {
  if (bayDown()) break;
  RC.buildingDamage.rotor(hangar, new THREE.Vector3(x, 10, z), new THREE.Vector3(0, 0, 1), 90000);
  for (let frame = 0; frame < 30; frame++) {
    RC.buildingDamage.update(0.1);
    const list = solids();
    if (RC.buildingDamage.fallen(hangar) && !bayDown()) {
      hurtOnly = true;
      /* whole, or breached: then the lengths of wall that stand */
      if (!RC.buildingDamage.footprint(hangar)) assert.deepEqual(boxes(list), whole, 'still as solid as before');
      else assert.ok(boxes(list).length > 1, 'the standing walls are solid');
    }
  }
}
assert.ok(hurtOnly, 'the hangar was hurt before any bay came down');
assert.ok(bayDown(), 'and then a bay came down');
assert.ok(boxes(solids()).length > 1, 'what still stands is solid');

/* a car inside is under the first floor, which the camera goes by */
assert.ok(RC.buildingDamage.ceilingAt(-55, 435) > 2, 'a ceiling over the middle of the ruin');
assert.equal(RC.buildingDamage.ceilingAt(0, 0), null, 'none out in the open');
/* and a look from inside stops at a wall that stands, somewhere round him */
const looks = [[-95, 435], [-15, 435], [-55, 475], [-55, 395]]
  .map(([x, z]) => RC.buildingDamage.sightAt(-55, 435, x, z));
assert.ok(looks.some(t => t < 1), 'a standing wall stops the look');
assert.equal(RC.buildingDamage.sightAt(0, 0, 5, 5), 1, 'clear in the open');
console.log('Hurt hangar: stays solid, then only what stands.');
