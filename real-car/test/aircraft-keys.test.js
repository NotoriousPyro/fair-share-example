/* node --test real-car/test/ — F boards and leaves aircraft as it does cars:
 * the nearer of the two wins, and one press does one thing. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(__dirname + '/../js/player.js', 'utf8');
const between = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

test('of an aircraft door and a car the nearer is offered', () => {
  const boarded = [];
  const g = { state: { mode: 'foot', pos: { x: 0, z: 0 } }, fall: null, car: null, air: null,
    enter() {}, exit() {}, CAR_HALF_WIDTH: 0.9, carIndoors: () => false, footPos: () => g.state.pos,
    RC: { armyBunker: { action: () => null },
      flight: { active: () => false, reach: () => g.air, board: () => boarded.push(1) } } };
  g.nearestCar = () => g.car;
  vm.runInNewContext(between('function action()', '/* why the door') +
    ';this.action = action;', g);
  g.car = { entry: { x: 2, z: 0 } };
  g.air = { craft: 'jet', distance: 0.5 };
  assert.strictEqual(g.action().craft, 'jet');
  g.action().run();
  assert.strictEqual(boarded.length, 1);
  /* against the car's flank, as far from the aircraft's door: the car */
  g.car = { entry: { x: 1.2, z: 0 } };
  g.air.distance = 1.2;
  assert.strictEqual(g.action().run, g.enter);
  g.car = { entry: { x: 2, z: 0 } };
  g.air.distance = 2.5;
  assert.strictEqual(g.action().run, g.enter);
  g.car = null;
  assert.strictEqual(g.action().craft, 'jet');
});

test('one press in an aircraft steps out and does nothing else', () => {
  let flying = true;
  const done = [], keys = {};
  const g = { enterKeys: () => ['KeyF'], atWheel: () => false, press: () => done.push('press'),
    act: () => done.push('act'), release() {}, pressed: 0,
    window: { addEventListener: (type, f) => { keys[type] = f; } },
    RC: { app: { getState: () => 'play' }, flight: { active: () => flying,
      stepOut: () => { flying = false; done.push('out'); } } } };
  vm.runInNewContext(between("window.addEventListener('keydown'", "window.addEventListener('blur'"), g);
  keys.keydown({ code: 'KeyF' });
  keys.keydown({ code: 'KeyF', repeat: true });
  keys.keyup({ code: 'KeyF' });
  assert.deepStrictEqual(done, ['out']);
  const flight = fs.readFileSync(__dirname + '/../js/flight.js', 'utf8');
  assert.doesNotMatch(flight, /KeyE/);
});

test('no hint in the air still names the old key', () => {
  const source = require('node:fs').readFileSync(__dirname + '/../js/flight.js', 'utf8');
  assert.doesNotMatch(source, /\bE (out|to step)|u00b7 E\b/);
});
