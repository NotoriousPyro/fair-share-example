/* node --test real-car/test/ — doors friends share: they stay put when one
 * player's town starts over or his building is made good. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const load = require('./helpers/load-shops.js');
const loadScript = require('./helpers/load-script.js');

/* one machine's lan/motion.js, knowing one shop */
function machine(id, role) {
  const sent = [], on = {};
  const front = { angle: 0, maxAngle: 1.6 };
  const shop = { id: 'shop 3,4', shell: { userData: { frontDoor: front } }, inside: null, front: { x: 0, z: 3 } };
  const RC = {
    lan: { id, role, peers: role === 'host' ? [2] : [], generation: () => 0, motion() {},
      define() {}, on: (t, fn) => { on[t] = fn; }, send: (t, d) => sent.push([t, Array.from(d)]) },
    homes: { list: [shop] }, buildingDamage: { fallen: () => false },
    player: { state: { mode: 'car', pos: { x: 0, z: 0 }, heading: 0 } }
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/lan/motion.js'), 'utf8'),
    { window: { RC }, RC, performance });
  RC.lanMotion.init(() => {}, () => {});
  return { RC, on, front, shop, sent };
}

test('a guest who starts over finds the doors as the others have them', () => {
  const g = machine(2, 'guest');
  g.on.leaf(['shop 3,4', 0, -1, 100], 1);
  assert.strictEqual(g.front.angle, 1.6);
  g.front.angle = 0;                     /* js/homes.js clear() */
  g.RC.lanMotion.cleared();
  assert.strictEqual(g.front.angle, 1.6);
});

test('a host who starts over tells the others his doors are shut', () => {
  const h = machine(1, 'host');
  h.front.angle = 1.6;
  h.RC.lanMotion.door(h.shop, null, 1);
  h.RC.lanMotion.update(0.1);
  h.sent.length = 0;
  h.front.angle = 0;
  h.RC.lanMotion.cleared();
  h.RC.lanMotion.update(0.1);
  assert.deepStrictEqual(h.sent.filter(s => s[0] === 'leaf'), [['leaf', ['shop 3,4', 0, -1, 0]]]);
});

test('a repaired shop shuts for everybody, on the host\'s word', () => {
  let restored;
  const game = load(), RC = game.RC;
  game.addEventListener = (type, fn) => { if (type === 'rc:structure-restored') restored = fn; };
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/homes.js'), 'utf8'), game);
  const shell = RC.models.buildings.frontage(8, 0, 2), told = [];
  RC.shopAccess.register('shop 3,4', shell, shell.userData.premises);
  const door = shell.userData.frontDoor;
  RC.lanMotion = { door: (h, leaf, f) => told.push([h.id, f]), occupied: () => false };

  RC.lan = { id: 2, role: 'guest' };
  door.angle = 1;
  restored({ detail: { body: shell } });
  assert.strictEqual(door.angle, 1, 'a guest waits to be told');
  RC.lan = { id: 1, role: 'host' };
  restored({ detail: { body: shell } });
  assert.strictEqual(door.angle, 0);
  assert.deepStrictEqual(told, [['shop 3,4', 0]]);
  RC.lanMotion.occupied = () => true;
  door.angle = 1;
  restored({ detail: { body: shell } });
  assert.strictEqual(door.angle, 1, 'not on a friend who is inside');
});
