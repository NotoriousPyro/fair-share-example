/* node --test real-car/test/*.test.js — shotgun, SMG and rifle: found, taken
 * in hand, fired, reloaded and run dry. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');

const start = require('./round.js');

test('each one wears a name tag and says which key takes it', () => {
  const g = start();
  assert.deepStrictEqual(g.tags, ['SHOTGUN', 'SMG', 'RIFLE']);
  g.walkTo('smg');
  assert.deepStrictEqual(g.said, ['SMG collected: press 7, or hold Q to choose it']);
});

test('walking onto one takes it loaded, and it lies there again later', () => {
  const g = start();
  assert.strictEqual(g.weapons.carried('shotgun'), 0);
  g.walkTo('shotgun');
  assert.strictEqual(g.weapons.carried('shotgun'), 1);
  g.hold('shotgun');
  let a = g.weapons.ammoState();
  assert.deepStrictEqual([a.mag, a.reserve], [6, 12]);
  g.walkTo('shotgun');
  assert.strictEqual(g.weapons.ammoState().reserve, 12);
  g.step(61);
  g.walkTo('shotgun');
  assert.strictEqual(g.weapons.ammoState().reserve, 24);
  assert.strictEqual(g.weapons.ammoState('pistol').reserve, 0);
});

test('one pull of the shotgun is eight pellets, one shell and one report', () => {
  const g = start();
  g.walkTo('shotgun');
  g.hold('shotgun');
  assert.strictEqual(g.weapons.fire().hit, 'car');
  assert.strictEqual(g.damage.length, 8);
  assert.strictEqual(g.weapons.ammoState().mag, 5);
  assert.deepStrictEqual(g.reports, ['shooting']);
  assert.strictEqual(g.weapons.state.shotsFired, 1);
  assert.strictEqual(g.weapons.fire().reason, 'cooldown');
});

test('shells go in one at a time, and switching away stops it', () => {
  const g = start();
  g.walkTo('shotgun');
  g.hold('shotgun');
  g.guns.ammo('shotgun').mag = 2;
  g.keys.KeyR = true;
  g.step(0.04);
  g.keys.KeyR = false;
  g.step(0.6);
  assert.strictEqual(g.weapons.ammoState().mag, 3);
  g.hold(null);
  g.step(3);
  assert.strictEqual(g.guns.ammo('shotgun').mag, 3);
  assert.strictEqual(g.guns.ammo('shotgun').reloading, false);
});

test('a held key fires the SMG until it is dry, but the rifle only once', () => {
  const g = start();
  g.walkTo('smg');
  g.hold('smg');
  g.keys.Space = true;
  g.step(4);
  assert.deepStrictEqual([g.weapons.ammoState().mag, g.damage.length], [0, 30]);
  assert.strictEqual(g.weapons.fire().reason, 'empty');
  g.keys.Space = false;
  g.step(2);
  g.walkTo('rifle');
  g.hold('rifle');
  g.keys.Space = true;
  g.step(4);
  assert.strictEqual(g.weapons.ammoState().mag, 4);
});

test('infinite ammunition spends nothing, and switched off it spends again', () => {
  const g = start();
  g.cheats.grant();
  for (const id of g.guns.IDS) {
    g.hold(id);
    g.cheats.set('infiniteAmmo', true);
    g.step(2);
    assert.ok(g.weapons.fire().fired);
    assert.strictEqual(g.weapons.ammoState().mag, g.guns.GUNS[id].mag);
    g.cheats.set('infiniteAmmo', false);
    g.step(2);
    assert.ok(g.weapons.fire().fired);
    assert.strictEqual(g.weapons.ammoState().mag, g.guns.GUNS[id].mag - 1);
  }
});

test('a new start takes all three', () => {
  const g = start();
  g.cheats.grant();
  g.weapons.restock();
  for (const id of g.guns.IDS) assert.strictEqual(g.weapons.carried(id), 0);
});
