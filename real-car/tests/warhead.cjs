/* The stolen warhead: taken once, armed only by a second press, and back in
   the vault when he is caught before it goes off. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
global.THREE = require('../js/vendor/three.min.js');
const line = { style: {}, setAttribute() {} };
global.document = { createElement: () => line, body: { appendChild() {}, classList: { contains: () => false } } };

const prop = { visible: true }, scene = new THREE.Scene(), blasts = [], stars = [];
let carried = 0;
const RC = global.RC = {
  core: { scene }, hud: { flash() {} }, combatInput: { heavy: 'warhead' },
  player: { state: { pos: new THREE.Vector3(1, 0, 2), heading: 0 }, touch: () => false },
  armyBunker: { raiseAlarm() {}, vault: { reach: 0.9, cradle: { x: 0, z: -2.1, hx: 0.8, hz: 1.5 }, warhead: prop, rest: new THREE.Vector3(), action: null } },
  police: { exceptional: event => stars.push(event) },
  blast: { detonate: (at, opts) => blasts.push([at.x, at.z, opts.kind, opts.owner]) },
  models: { heavyWeapons: { make: () => new THREE.Group() } },
  weapons: { giveWarhead: () => { carried = 1; }, takeWarhead: () => { carried = 0; } }
};
require('../js/warhead.js');
const vault = RC.armyBunker.vault;
const wait = seconds => { for (let i = 0; i < seconds * 10; i++) RC.warhead.update(0.1); };
const take = () => {
  wait(0.1);
  const offer = vault.action({ x: 0, z: 0 });
  assert.equal(offer.text, 'Take');
  offer.run();
};

assert.equal(RC.warhead.use().fired, false, 'nothing to arm before the theft');
wait(0.1);
assert.equal(vault.action({ x: 5, z: 0 }), null, 'out of reach');
take();
assert.deepEqual([RC.warhead.state, carried, prop.visible, stars], ['carried', 1, false, ['warhead']]);
wait(0.1);
assert.equal(vault.action, null, 'no second one to take');

/* one press, or two in one instant, or two far apart, arm nothing */
assert.equal(RC.warhead.use().fired, false);
assert.equal(RC.warhead.use().fired, false);
wait(10);
assert.equal(RC.warhead.use().fired, false);
assert.equal(RC.warhead.state, 'carried');

/* caught with it: the army has it back */
RC.warhead.recover();
assert.deepEqual([RC.warhead.state, carried, prop.visible], ['vault', 0, true]);
take();

/* armed, then caught before it goes off: no blast */
RC.warhead.use(); wait(1);
assert.equal(RC.warhead.use().fired, true);
assert.equal(carried, 0);
assert.equal(scene.children.length, 1, 'it stands on the ground');
RC.warhead.recover();
wait(60);
assert.deepEqual([blasts.length, scene.children.length, RC.warhead.state], [0, 0, 'vault']);

/* armed and left: one blast, where it was set down, and it is gone for good */
take();
RC.warhead.use(); wait(1); RC.warhead.use();
wait(29);
assert.equal(blasts.length, 0, 'time to get away');
wait(3);
assert.deepEqual(blasts, [[1, 1.2, 'warhead', 'player']]);
RC.warhead.recover();
wait(1);
assert.deepEqual([RC.warhead.state, vault.action], ['spent', null]);
RC.warhead.reset();
wait(0.1);
assert.equal(RC.warhead.state, 'vault');
/* a friend's clock only counts down: the host says when the bomb is gone. He
   also tells a dedicated city of the first press, which it times itself */
const said = [];
RC.lanPopulation = { guest: () => true };
RC.warhead.net = msg => said.push(msg[0]);
RC.warhead.heard(['state', [0, 0, [[7, 1, 0, 2, 0, 0.2]], [], 0]], 1);
RC.warhead.tick(0.3);
assert.equal(RC.warhead.bombs.length, 1, 'still there');
RC.warhead.heard(['yours', 'case'], 1);
RC.warhead.use(); wait(1); RC.warhead.use();
assert.deepEqual(said, ['press', 'arm']);
console.log('Warhead: taken once, armed on purpose, recovered if caught, one blast.');
