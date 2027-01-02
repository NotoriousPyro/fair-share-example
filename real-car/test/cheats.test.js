'use strict';
const assert = require('node:assert/strict');
const test = require('./helpers/test.js');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function open(role) {
  const sent = [], listeners = {};
  let grants = 0;
  const lan = {
    role,
    on(type, fn) { listeners[type] = fn; },
    define(type, spec) { this.spec = spec; },
    send(type, data, peer) { sent.push([type, [...data], peer]); }
  };
  const RC = { lan, weapons: { grantAll() { grants++; } } };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/cheats.js', 'utf8'), {
    window: { RC }, RC
  });
  return { RC, cheats: RC.cheats, lan, listeners, sent, get grants() { return grants; } };
}

test('host publishes both toggles, includes late arrivals and can grant weapons', () => {
  const g = open('host');
  assert.equal(g.cheats.invincible, false);
  assert.equal(g.cheats.infiniteAmmo, false);
  g.cheats.set('infiniteAmmo', true);
  g.listeners.join(3);
  assert.deepEqual(g.sent.at(-1), ['cheats', [false, true, false], 3]);
  g.listeners.cheats([true, false, true], 3);
  assert.equal(g.cheats.invincible, false);
  assert.equal(g.grants, 0);
  g.cheats.grant();
  assert.equal(g.grants, 1);
  assert.deepEqual(g.sent.at(-1), ['cheats', [false, true, true], undefined]);
});

test('the money button adds a million that is saved, and never past an exact sum', () => {
  const stored = {};
  const window = { RC: {}, localStorage: {
    getItem: key => stored[key] || null, setItem(key, value) { stored[key] = value; } } };
  window.window = window;
  vm.createContext(window);
  const run = name => loadScript.run(fs.readFileSync(__dirname + '/../js/' + name, 'utf8'), window);
  run('save.js');
  run('cheats.js');
  assert.equal(window.RC.cheats.addCash(), true);
  assert.equal(window.RC.cheats.addCash(), true);
  assert.equal(JSON.parse(stored['real-car-v1']).wallet, 2000200);
  window.RC.save.load().wallet = Number.MAX_SAFE_INTEGER - 10;
  assert.equal(window.RC.cheats.addCash(), false);
  assert.equal(window.RC.save.wallet(), Number.MAX_SAFE_INTEGER - 10);
});

test('guests can only receive cheats and grants from the host', () => {
  const g = open('guest');
  g.cheats.set('invincible', true);
  g.cheats.grant();
  assert.equal(g.cheats.addCash(), false);
  g.listeners.cheats([true, true, true], 3);
  assert.equal(g.cheats.invincible, false);
  assert.equal(g.grants, 0);
  assert.equal(g.sent.length, 0);
  assert.equal(g.lan.spec.valid([true, 1, false]), null);
  g.listeners.cheats([true, true, true], 1);
  assert.equal(g.cheats.invincible, true);
  assert.equal(g.cheats.infiniteAmmo, true);
  assert.equal(g.grants, 1);
  g.listeners.end();
  assert.equal(g.cheats.invincible, false);
  assert.equal(g.cheats.infiniteAmmo, false);
});

test('vehicle damage off spares what a player drives, a friend\'s copy and nothing else', () => {
  const g = open('host');
  const own = { userData: {} }, other = { userData: {} }, friends = { userData: { lanGhost: 2 } };
  Object.assign(g.RC, { car: { mesh: own }, player: { state: { mode: 'driving', car: { mesh: own } } } });
  assert.strictEqual(g.cheats.protectsVehicle(own), false);
  g.cheats.set('vehicleDamage', false);
  assert.deepEqual(g.sent.at(-1), ['cheats', [false, false, false, true], undefined]);
  assert.ok(g.cheats.protectsVehicle(own) && g.cheats.protectsVehicle(friends));
  assert.strictEqual(g.cheats.protectsVehicle(other), false);
  g.RC.player.state.car = { mesh: other };                     /* a taken car */
  assert.ok(g.cheats.protectsVehicle(other));
  assert.strictEqual(g.cheats.protectsVehicle(own), false);
  g.RC.player.state.mode = 'foot';
  assert.strictEqual(g.cheats.protectsVehicle(other), false);
  const craft = { userData: {} };
  g.RC.flight = { active: () => true, craft: { mesh: craft } };
  assert.ok(g.cheats.protectsVehicle(craft));
  g.RC.flight.active = () => false;
  const tank = { userData: {} };
  g.RC.player.state.mode = 'tank';
  g.RC.player.state.car = { kind: 'tank', mesh: tank };
  assert.ok(g.cheats.protectsVehicle(tank), 'the tank its driver is aboard');
  assert.strictEqual(g.cheats.protectsVehicle(other), false, 'a tank somebody else drives');
});

test('a guest takes the damage switch from the host, and an old message leaves damage on', () => {
  const g = open('guest');
  g.listeners.cheats([false, false, false, true], 1);
  assert.strictEqual(g.cheats.vehicleDamage, false);
  g.listeners.cheats([false, false, false], 1);
  assert.strictEqual(g.cheats.vehicleDamage, true);
});
