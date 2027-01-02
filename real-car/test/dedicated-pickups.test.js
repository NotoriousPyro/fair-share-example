/* node --test — in a dedicated city a browser takes a pickup only when the
 * city gives it: two browsers with the game's own weapons and messages. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const path = require('node:path');
const web = require('../lan-host/server.js');
const rules = require('../lan-host/dedicated/rules.js');
const worlds = require('../lan-host/dedicated/world.js');
const start = require('./round.js');

const game = rules.load(web.fromFolder(path.join(__dirname, '..')));

function city() {
  let now = 0;
  const world = worlds.create(game, () => now);
  const browsers = [], wire = [];
  const hear = (b, type, d) => wire.push(() => b.on[type] && b.on[type](JSON.parse(JSON.stringify(d))));
  const session = {
    send: (p, type, d) => hear(browsers[p.id], type, d),
    broadcast: (type, d) => browsers.forEach(b => hear(b, type, d))
  };
  function browser(tuning) {
    const id = browsers.length, g = start(tuning), on = {};
    g.on = on;
    g.sent = [];
    g.RC.lan = { id: id + 2, role: 'guest', dedicated: true, capacity: 32, peers: [],
      define() {}, on: (type, fn) => { on[type] = fn; },
      send: (type, d) => {
        g.sent.push(type);
        const at = g.RC.player.state.pos;
        const here = { x: at.x, y: at.y, z: at.z };
        if (world.actions[type]) wire.push(() => world.actions[type](session, { id }, d, here));
      } };
    g.RC.save = { held: () => false };
    /* state.js wraps these, which nothing here touches */
    g.RC.buildingDamage = {};
    g.RC.furnitureImpact = {};
    g.run('lan/collapse-state.js');
    g.run('lan/state.js');
    g.RC.lanState.init();
    browsers.push(g);
    return g;
  }
  /* what is on the way arrives */
  const deliver = () => { while (wire.length) wire.shift()(); };
  const pass = s => { now += s * 1000; world.restock(session); deliver(); };
  return { browser, deliver, pass };
}

const beside = (g, far) => {
  const at = g.guns.stand('shotgun');
  g.RC.player.state.pos.set(at.x + far, at.y, at.z);
};
const has = g => g.guns.owned('shotgun');
const left = g => g.guns.spots()[0];

test('nothing is taken, early or at once by two, until the city says so', () => {
  const c = city(), a = c.browser(), b = c.browser();
  beside(a, 3);
  a.step(1);
  assert.ok(!a.sent.includes('pickup'), 'out of reach nothing is asked');
  beside(a, 0);
  beside(b, 0);
  a.step(0.05);
  b.step(0.05);
  assert.ok(!has(a) && !has(b) && left(a) === 0, 'asked, not taken');
  c.deliver();
  assert.ok(has(a) && !has(b), 'the first has it');
  assert.ok(left(a) === 60 && left(b) === 60, 'and it is gone for both');
  assert.ok(!a.sent.includes('guns') && !a.sent.includes('spots'), 'no browser tells the city what is taken');
});

test('it lies there again only when the city has restocked it', () => {
  const c = city(), a = c.browser(), b = c.browser();
  beside(a, 0);
  a.step(0.05);
  c.deliver();
  a.RC.player.state.pos.set(0, 0, 0);
  a.step(70);
  b.step(70);
  assert.ok(left(a) === 60 && left(b) === 60, 'no browser counts it down');
  c.pass(59);
  assert.strictEqual(left(a), 60);
  c.pass(1);
  assert.ok(left(a) === 0 && left(b) === 0);
  beside(b, 0);
  b.step(0.05);
  c.deliver();
  assert.ok(has(b));
});

test('ammo and the heavy stands are asked for the same way', () => {
  const c = city(), a = c.browser(game.data.tuning);
  a.RC.models.heavyWeapons = { pickup: () => new a.THREE.Object3D() };
  a.RC.launcherGuide.update = () => {};
  /* the stands are set out beside where the game starts */
  const way = game.data.pois.start;
  a.RC.car.state.pos.set(way.x, 0, way.z);
  a.RC.car.state.heading = Math.atan2(-way.headingVector.x, -way.headingVector.z);
  a.step(0.05);
  const reserve = () => a.weapons.ammoState().reserve, before = reserve();
  const spot = game.data.tuning.weapons.pistol.pickups[0];
  a.RC.player.state.pos.set(spot.x, 0, spot.z);
  a.step(0.05);
  assert.strictEqual(reserve(), before);
  c.deliver();
  assert.ok(reserve() > before);
  a.RC.player.state.pos.copy(a.weapons.stand('grenade'));
  a.step(0.05);
  assert.strictEqual(a.weapons.carried('grenade'), 0);
  c.deliver();
  assert.ok(a.weapons.carried('grenade') > 0);
});
