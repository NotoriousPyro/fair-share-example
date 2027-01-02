const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = vm.createContext({ THREE: { Vector3: function () {} } });
  context.window = context;
  const run = name => loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  run('wounds');
  run('npc-wounds');
  const RC = vm.runInContext('RC', context);
  const fallen = [];
  RC.weapons = { fell: root => { root.userData.shotDown = true; fallen.push(root); return true; } };
  const person = () => ({ parent: {}, userData: { wounds: RC.wounds.create() }, getObjectByName: () => null });
  const shoot = (root, part, roll) => {
    RC.wounds.resolve(root.userData.wounds, { part, side: 'L' }, () => roll);
    return RC.npcWounds.strike(root, { outcome: root.userData.wounds.outcome, dir: { x: 0, z: 1 } });
  };
  return { RC, fallen, person, shoot };
}

test('one hit in the leg or arm leaves him fighting, slower', () => {
  const { RC, fallen, person, shoot } = load();
  const leg = person(), arm = person();
  assert.strictEqual(shoot(leg, 'leg', 0.99), false);
  assert.strictEqual(shoot(arm, 'arm', 0.99), false);
  assert.strictEqual(fallen.length, 0);
  assert.strictEqual(RC.npcWounds.slow(leg), 0.5);
  assert.strictEqual(RC.npcWounds.delay(arm), 2);
  assert.ok(RC.npcWounds.sway(arm) > 0 && RC.npcWounds.sway(leg) === 0);
  assert.ok(RC.npcWounds.hurt(leg) && !RC.npcWounds.hurt(person()));
});

test('one shot down lives and bleeds to death once; aid stops it', () => {
  const { RC, fallen, person, shoot } = load();
  const left = person(), seen = person();
  /* the roll that downs a man shot through the body without killing him */
  assert.strictEqual(shoot(left, 'torso', 0.2), true);
  assert.strictEqual(shoot(seen, 'torso', 0.2), true);
  assert.ok(left.userData.downed && left.userData.shotDown);
  shoot(left, 'torso', 0.99);
  RC.npcWounds.aid(seen);
  for (let i = 0; i < 600; i++) RC.npcWounds.update(0.5);
  assert.strictEqual(left.userData.wounds.outcome, 'dead');
  assert.strictEqual(left.userData.downed, false);
  assert.strictEqual(seen.userData.wounds.outcome, 'down');
  assert.strictEqual(fallen.length, 2);
});

test('an officer put away and brought out again is unhurt and counts as a new crime', () => {
  const { RC, fallen, person, shoot } = load();
  const officer = person();
  shoot(officer, 'leg', 0.99);
  officer.userData.harmReported = true;
  RC.npcWounds.heal(officer);
  assert.ok(!RC.npcWounds.hurt(officer) && !officer.userData.harmReported);
  assert.strictEqual(RC.npcWounds.slow(officer), 1);
  for (let i = 0; i < 600; i++) RC.npcWounds.update(0.5);
  assert.strictEqual(fallen.length, 0);
});
