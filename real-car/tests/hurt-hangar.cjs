/* A rotor strike that hurts a building without bringing a bay down must
   leave it solid. It used to throw from every look at the solids, which
   stopped the flight update and hung the helicopter in the air. */
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');

const game = { console: { log: console.log, warn() {}, error() {} }, performance };
game.window = game.self = game;
vm.createContext(game);
['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tyre-forces', 'models/buildings',
  'models/fractured-wall', 'models/exposed-room', 'models/interior-damage', 'models/roof-debris', 'rotor-strike', 'building-damage', 'car']
  .forEach(name => vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game));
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
let hurtOnly = false;
for (let z = 444; z >= 426; z -= 3) for (let x = -66; x <= -44; x += 2) {
  if (RC.buildingDamage.footprint(hangar)) break;
  RC.buildingDamage.rotor(hangar, new THREE.Vector3(x, 10, z), new THREE.Vector3(0, 0, 1), 90000);
  for (let frame = 0; frame < 30; frame++) {
    RC.buildingDamage.update(0.1);
    const list = solids();
    if (RC.buildingDamage.fallen(hangar) && !RC.buildingDamage.footprint(hangar)) {
      hurtOnly = true;
      assert.deepEqual(boxes(list), whole, 'still as solid as before');
    }
  }
}
assert.ok(hurtOnly, 'the hangar was hurt before any bay came down');
const stands = RC.buildingDamage.footprint(hangar);
assert.ok(stands, 'and then a bay came down');
assert.ok(boxes(solids()).length > 1, 'what still stands is solid, bay by bay');
console.log('Hurt hangar: stays solid, then only what stands.');
