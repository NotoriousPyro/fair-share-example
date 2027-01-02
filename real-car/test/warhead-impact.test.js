/* node --test real-car/test/ — the warhead's flash takes people at once. */
const test = require('./helpers/test.js'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function load(cheats) {
  const player = { mode: 'foot', pos: { x: 10, y: 0, z: 0 } };
  const game = { Math, Infinity, deaths: 0, harm: [], app: 'play' };
  game.window = game;
  vm.createContext(game);
  const THREE = require('../js/vendor/three.min.js');
  game.THREE = THREE;
  game.RC = {
    cheats, player: { state: player }, car: { state: { pos: { x: 10, z: 0 } }, groundHeight: () => 0 },
    app: { getState: () => game.app },
    satnavHealth: { hurt: n => { game.harm.push(n); game.app = 'dead'; } },
  };
  for (const name of ['warhead-impact', 'blast-effects']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game);
  }
  return game;
}
const at = { x: 0, y: 1, z: 0 };

test('everybody inside dies at once, each from one list made before anybody moves', () => {
  const game = load({ invincible: false });
  const order = [];
  const person = x => ({ at: { x, y: 1, z: 0 }, die: () => { order.push('die ' + x); return x; } });
  game.RC.warheadImpact.add(() => { order.push('list'); return [person(20), person(149), person(151)]; });
  game.RC.warheadImpact.add(() => { order.push('list'); return []; });
  const event = game.RC.warheadImpact.strike(at);
  assert.equal(order.join(), 'list,list,die 20,die 149');
  assert.equal(event.struck.join(), '20,149');
  assert.equal(game.harm.join(), 'Infinity', 'the player too');
  assert.ok(game.RC.warheadImpact.strike(at).id > event.id);
  assert.equal(game.harm.length, 1, 'the dead do not die again');
});

test('the player survives it when invincible', () => {
  const game = load({ invincible: true });
  game.RC.warheadImpact.strike(at);
  assert.equal(game.harm.length, 0);
});

test('what is left of the blast spares the car of a new life, and nothing else', () => {
  const impact = load({}).RC.warheadImpact;
  const since = impact.life;
  assert.ok(!impact.spares(since, { x: 10, z: 0 }));
  impact.respawned();
  assert.ok(impact.spares(since, { x: 10, z: 0 }));
  assert.ok(!impact.spares(since, { x: 60, z: 0 }));
  assert.ok(!impact.spares(impact.life, { x: 10, z: 0 }), 'a later blast counts');
});

test('passers-by die with it, the lying hurt too, and only once', () => {
  const game = load({ invincible: true });
  const source = fs.readFileSync(path.join(__dirname, '../js/pedestrians.js'), 'utf8')
    .replace('function removeWalker(', 'window.walkers = walkers;\n  function removeWalker(');
  loadScript.run(source, game);
  const walker = (x, down) => {
    const w = { x, z: 0, down, shot: 0, root: { position: { y: 0 }, userData: { downed: down } } };
    w.root.userData.onShot = () => { w.shot++; };
    return w;
  };
  const standing = walker(40, false), lying = walker(50, true), far = walker(200, false);
  game.walkers.push(standing, lying, far);
  assert.equal(game.RC.warheadImpact.strike(at).struck.length, 2);
  assert.deepEqual([standing.shot, lying.shot, far.shot], [1, 0, 0]);
  assert.ok(standing.killed && lying.killed && !far.killed);
  assert.equal(lying.root.userData.downed, false, 'no ambulance case');
  assert.equal(game.RC.warheadImpact.strike(at).struck.length, 0, 'not a second time');
});

test('the rings leave the walls to the wave, so none is hit twice', () => {
  const game = load({ invincible: true }), walls = [];
  game.RC.core = { scene: new game.THREE.Scene() };
  game.RC.flameTexture = { flame: () => null, smoke: () => null };
  game.RC.camera = { shake: () => {}, camera: null };
  game.RC.buildingDamage = { blast: (p, radius, joules) => walls.push(joules), covers: () => false, version: () => 0 };
  game.RC.blast.detonate(at, { kind: 'warhead' });
  for (let t = 0; t < 2; t += 0.1) game.RC.blast.update(0.1);
  assert.equal(walls.length, 0);
  game.RC.blast.detonate(at, { kind: 'tnt' });
  game.RC.blast.update(0.1);
  assert.equal(walls.length, 1, 'other charges still break walls here');
});

test('the bunker takes one blow from each explosion, a warhead too', () => {
  const game = load({ invincible: true }), blows = [];
  game.RC.core = { scene: new game.THREE.Scene() };
  game.RC.flameTexture = { flame: () => null, smoke: () => null };
  game.RC.camera = { shake: () => {}, camera: null };
  game.RC.armyBunker = { blast: (p, radius, joules) => blows.push(joules) };
  game.RC.blast.detonate(at, { kind: 'warhead' });
  for (let t = 0; t < 2; t += 0.1) game.RC.blast.update(0.1);
  game.RC.blast.detonate(at, { kind: 'tnt' });
  game.RC.blast.update(0.1);
  assert.deepStrictEqual(blows, [2200000, 650000]);
});
