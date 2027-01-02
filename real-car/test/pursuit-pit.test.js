/* node --test real-car/test/ — the PIT: a cruiser draws up to a rear quarter,
 * turns in, and after a miss comes again; it takes a flank that is clear. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');

function chase(clear) {
  const window = { RC: {} };
  vm.runInNewContext(fs.readFileSync(__dirname + '/../js/pursuit-pit.js', 'utf8'), { window, RC: window.RC });
  const pit = window.RC.pursuitPit;
  const car = { pos: { x: 0, z: 0 }, heading: 0, speed: 20, contact: false };
  const v = { x: 3, z: 15, fx: 0, fz: -1, speed: 20 };
  const ends = [];
  const world = { time: 0, allowed: true, car, cruisers: [v], clear: clear || (() => true),
    begin: unit => { unit.directMode = 'intercept'; },
    end: (unit, struck) => { ends.push(struck); unit.directMode = 'return'; } };
  /* he drives straight on; touching is the two bodies side by side */
  const run = (seconds, until) => {
    for (let t = 0; t < seconds; t += 1 / 30) {
      world.time += 1 / 30;
      car.pos.z -= car.speed / 30;
      car.contact = Math.abs(v.x - car.pos.x) < 2 && Math.abs(v.z - car.pos.z) < 4.6;
      pit.update(1 / 30, world);
      if (v.directMode === 'pit') pit.drive(v, 1 / 30);
      else { v.z -= car.speed / 30; }
      if (until && pit.phase === until) return true;
    }
    return !until;
  };
  return { window, pit, car, v, ends, run, world };
}

test('it draws up beside a rear quarter, turns in, touches and lets go', () => {
  const c = chase();
  assert.ok(c.run(8, 'strike'));
  assert.ok(c.v.z - c.car.pos.z > 2 && Math.abs(c.v.x - c.car.pos.x) > 1.8, 'behind and beside');
  assert.ok(c.run(2, 'leave'), 'contact');
  c.run(2);
  assert.deepStrictEqual(c.ends, [true]);
});

test('he swerves clear of the strike: it draws up and tries again', () => {
  const c = chase();
  c.run(8, 'strike');
  c.car.pos.x -= 4;
  assert.ok(c.run(2, 'line'), 'back to drawing up');
  assert.ok(c.run(8, 'strike'));
});

test('a blocked flank is left for the other, and none at all means no try', () => {
  const left = chase(x => x < 1);
  assert.ok(left.run(8, 'strike'));
  assert.ok(left.v.x < 0);
  const none = chase(() => false);
  none.run(2);
  assert.strictEqual(none.pit.phase, '');
});

test('he slows to a stop: the cruiser gives it up', () => {
  const c = chase();
  c.run(1);
  c.car.speed = 3;
  c.run(0.2);
  assert.deepStrictEqual(c.ends, [false]);
});

test('a cruiser too damaged to drive does not try, and gives up one begun', () => {
  const c = chase();
  let fit = false;
  c.window.RC.aiVehicleDamage = { mobile: () => fit, speed: (mesh, v, want) => want };
  c.window.RC.models = { wheelDamage: { effects: () => null } };
  c.v.mesh = { position: { set() {} }, rotation: {} };
  c.run(1);
  assert.strictEqual(c.pit.phase, '');
  fit = true;
  c.run(1);
  assert.strictEqual(c.pit.phase, 'line');
  fit = false;
  c.run(0.1);
  assert.strictEqual(c.pit.phase, '');
  assert.strictEqual(c.ends.length, 1);
});
