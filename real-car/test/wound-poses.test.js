const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const context = vm.createContext({ console: { warn() {} } });
  context.window = context;
  for (const name of ['vendor/three.min', 'wounds', 'models/wound-poses']) {
    loadScript.run(fs.readFileSync(`${__dirname}/../js/${name}.js`, 'utf8'), context);
  }
  return context;
}

/* a skeleton of the bones the game's people have */
function person(THREE) {
  const root = new THREE.Group();
  const bone = (name, parent, x, y, z) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const spine = bone('spine', root, 0, 0.9, 0);
  for (const [s, x] of [['l', -0.2], ['r', 0.2]]) {
    const leg = bone('leg-' + s, root, x / 2, 0.9, 0);
    bone('knee-' + s, leg, 0, -0.43, 0);
    bone('elbow-' + s, bone('arm-' + s, spine, x, 0.55, 0), 0, -0.28, 0);
  }
  new THREE.Group().add(root);
  return root;
}

const pose = root => {
  const out = [];
  root.traverse(o => { if (o.isBone) out.push(...o.quaternion.toArray().map(v => +v.toFixed(4))); });
  return out.join();
};

test('hurt, bleeding out and dead look different, and nothing is left behind', () => {
  const { RC, THREE } = load();
  const root = person(THREE), rest = pose(root);
  const state = root.userData.wounds = RC.wounds.create();
  RC.woundPoses.watch(root);
  const frame = () => { RC.woundPoses.restore(); RC.woundPoses.apply(1 / 30); return pose(root); };
  assert.strictEqual(frame(), rest, 'unhurt');

  state.wounds.push({ part: 'arm', side: 'R' });
  state.outcome = 'wounded';
  const held = frame();
  assert.notStrictEqual(held, rest);
  assert.strictEqual(frame(), held, 'no creeping from frame to frame');

  state.outcome = 'down';
  state.bleed = 0.6;
  root.userData.shotDown = true;
  for (let i = 0; i < 120; i++) frame();
  const first = frame();
  for (let i = 0; i < 20; i++) frame();
  assert.notStrictEqual(frame(), first, 'still moving');

  state.outcome = 'dead';
  assert.notStrictEqual(frame(), rest, 'no snap');
  for (let i = 0; i < 60; i++) frame();
  assert.strictEqual(frame(), rest, 'lies as the fall left them');
  RC.woundPoses.restore();
  assert.strictEqual(pose(root), rest);

  /* the same figure sent out again as somebody else */
  root.userData.woundsFell = true;
  root.userData.shotDown = false;
  assert.strictEqual(frame(), rest);
});

test('someone killed outright never stirs', () => {
  const { RC, THREE } = load();
  const root = person(THREE), rest = pose(root);
  root.userData.wounds = { outcome: 'dead', wounds: [{ part: 'head' }], bleed: 0 };
  root.userData.shotDown = true;
  RC.woundPoses.watch(root);
  for (let i = 0; i < 90; i++) RC.woundPoses.apply(1 / 30);
  assert.strictEqual(pose(root), rest);
});
