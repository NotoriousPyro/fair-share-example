const test = require('./helpers/test.js');
const assert = require('node:assert');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const window = {};
const context = vm.createContext({ window, RC: (window.RC = {}), Math });
loadScript(context, require('node:path').join(__dirname, '../js/sounds/engine-perspective.js'));
const { hear } = window.RC.enginePerspective;

const car = { size: { x: 1.8, z: 4.5, height: 1.45 }, enclosed: true, open: 0 };
const behind = { x: 0, y: 2, z: 6 }, ahead = { x: 0, y: 1, z: -3 }, seat = { x: -0.28, y: 1.2, z: 0 };

test('the tail pipe leads behind, intake and block at the bonnet', () => {
  const rear = hear(behind, car).gain, front = hear(ahead, car).gain;
  assert.ok(rear.outlet > rear.intake && rear.outlet > rear.block);
  assert.ok(front.intake > front.outlet && front.block > front.outlet);
});

test('the cabin filters the air paths and keeps the block and the exhaust pulse', () => {
  const inside = hear(seat, car), out = hear(behind, car);
  assert.strictEqual(inside.cabin, 1);
  assert.ok(inside.hz.outlet < 1000 && inside.hz.intake < 1500);
  assert.ok(inside.hz.block > inside.hz.outlet);
  assert.ok(inside.gain.outlet > 0.5 && inside.gain.block >= 1);
  assert.strictEqual(out.cabin, 0);
  assert.ok(out.hz.outlet > 15000);
});

test('an open door lets the outside in, and a motorbike has no cabin', () => {
  assert.ok(hear(seat, { ...car, open: 1 }).hz.outlet > 2 * hear(seat, car).hz.outlet);
  assert.strictEqual(hear(seat, { ...car, enclosed: false }).cabin, 0);
});

test('the mix has no jumps round the car or from the seat outwards', () => {
  const paths = [
    i => ({ x: 5 * Math.sin(i / 100), y: 2, z: 5 * Math.cos(i / 100) }),
    i => ({ x: -0.28 - i / 100, y: 1.2, z: 0 })
  ];
  for (const path of paths) {
    let last = hear(path(0), car);
    for (let i = 1; i <= 629; i++) {
      const now = hear(path(i), car);
      for (const name of ['outlet', 'intake', 'block']) {
        assert.ok(Math.abs(now.gain[name] - last.gain[name]) < 0.03);
        assert.ok(Math.abs(Math.log2(now.hz[name] / last.hz[name])) < 0.25);
      }
      last = now;
    }
  }
});
