/* node --test real-car/test/ — a friend sees the host's raised hands and cuffs
 * under arrest. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const source = name => fs.readFileSync(__dirname + '/../js/lan/' + name, 'utf8');
const NAMES = ['spine', 'armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR'];

function rig() {
  const r = { palmR: new THREE.Vector3() };
  NAMES.forEach(n => { r[n] = new THREE.Bone(); });
  return r;
}

function load(role) {
  const sent = [], handlers = {}, specs = {};
  const RC = {
    lan: { role, id: role === 'host' ? 1 : 2, peers: [role === 'host' ? 2 : 1],
      send: (type, d) => sent.push(specs[type].valid(JSON.parse(JSON.stringify(d)))),
      define: (type, spec) => { specs[type] = spec; }, on: (type, fn) => { handlers[type] = fn; } },
    core: { scene: new THREE.Group() },
    models: { handcuffs: () => new THREE.Group() }
  };
  vm.runInNewContext(source('arrest-view.js'), { window: { RC }, RC, THREE });
  RC.lanArrest.init();
  return { RC, sent, handlers };
}

test('raised hands and cuffs reach a friend, and go when the arrest does', () => {
  const host = load('host'), guest = load('guest');
  const mine = rig(), cuffs = new THREE.Group();
  mine.armL.rotation.z = -2.2;
  cuffs.position.set(3, 1, 4);
  let on = true;
  host.RC.app = { getState: () => 'play' };
  host.RC.player = { get body() { return { rig: mine }; } };
  host.RC.arrest = { get posing() { return on; }, get cuffs() { return on ? cuffs : null; } };
  const friend = { rig: rig(), root: { visible: true } };
  guest.RC.lanWorld = { avatar: () => friend };
  guest.RC.lanArms = { restore() {} };

  const step = () => {
    host.RC.lanArrest.update(0.1);
    host.sent.splice(0).forEach(d => guest.handlers.arrest(d, 1));
    guest.RC.lanArrest.restore(friend);
    guest.RC.lanArrest.update(0.1);
  };
  step();
  assert.ok(friend.rig.armL.quaternion.angleTo(mine.armL.quaternion) < 0.01, 'his hands are up');
  const drawn = guest.RC.core.scene.children[0];
  assert.ok(drawn.visible && drawn.position.distanceTo(cuffs.position) < 0.01, 'the cuffs are there');

  /* busted: the scene is gone on the host, and the friend still sees it */
  let state = 'busted';
  host.RC.app.getState = () => state;
  on = false;
  step();
  assert.ok(friend.rig.armL.quaternion.angleTo(mine.armL.quaternion) < 0.01 && drawn.visible);

  state = 'play';
  step();
  assert.strictEqual(friend.rig.armL.quaternion.angleTo(new THREE.Quaternion()), 0);
  assert.strictEqual(drawn.visible, false);
  host.RC.lanArrest.update(0.1);
  assert.strictEqual(host.sent.length, 0, 'said once');
});
