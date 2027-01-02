/* node --test real-car/test/ — the turret slews at the rate it is given:
 * the AI keeps the old 0.7 rad/s, the player's hand is brisker, and the
 * elevation limits still hold. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('fs');
const vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function boot() {
  const context = { RC: {}, console };
  context.window = context.self = context;
  /* the camouflage canvas: every 2d call is absorbed */
  const ctx2d = new Proxy({ canvas: null }, {
    get: (o, k) => (k in o ? o[k] : () => {}),
    set: (o, k, v) => { o[k] = v; return true; }
  });
  context.document = { createElement: () => (
    { width: 0, height: 0, getContext: () => ctx2d }) };
  vm.createContext(context);
  loadScript.run(fs.readFileSync(__dirname + '/../js/vendor/three.min.js', 'utf8'), context);
  context.RC.car = { groundHeight: () => 0 };
  loadScript.run(fs.readFileSync(__dirname + '/../js/models/army-tank.js', 'utf8'), context);
  return context;
}

/* seconds for the turret to swing 1.5 rad towards a point off to one side */
function swingSeconds(context, rate) {
  const THREE = context.THREE;
  const tank = context.RC.models.armyTank.create({ pos: new THREE.Vector3(0, 0, 0) });
  const at = new THREE.Vector3(-10, 1.57, 0.15);
  let t = 0;
  for (let i = 0; i < 200 && Math.abs(tank.turret.rotation.y) < 1.5; i++) {
    tank.aim(at, 0.05, rate);
    t += 0.05;
  }
  return t;
}

test('the AI keeps the old 0.7 rad/s slew', () => {
  const context = boot();
  const t = swingSeconds(context);            /* no rate: the default */
  assert.ok(t > 1.9 && t < 2.4, 'about 2.1 s for 1.5 rad at 0.7 rad/s, got ' + t);
});

test('the player rate swings a half turn in about 1.3 s', () => {
  const context = boot();
  const t = swingSeconds(context, 2.5);
  assert.ok(t > 0.5 && t < 0.8, 'about 0.6 s for 1.5 rad at 2.5 rad/s, got ' + t);
  /* a full half turn: pi rad at 2.5 rad/s */
  const THREE = context.THREE;
  const tank = context.RC.models.armyTank.create({ pos: new THREE.Vector3(0, 0, 0) });
  const behind = new THREE.Vector3(0, 1.57, 20);   /* astern: half a turn away */
  let turned = 0;
  for (let i = 0; i < 200 && Math.abs(tank.turret.rotation.y) < Math.PI - 0.01; i++) {
    tank.aim(behind, 0.05, 2.5);
    turned += 0.05;
  }
  assert.ok(turned > 1.1 && turned < 1.5, 'half a turn in ~1.26 s, got ' + turned);
});

test('the elevation limits still hold at the player rate', () => {
  const context = boot();
  const THREE = context.THREE;
  const tank = context.RC.models.armyTank.create({ pos: new THREE.Vector3(0, 0, 0) });
  const high = new THREE.Vector3(0, 50, -10);      /* far above: wants max elevation */
  const low = new THREE.Vector3(0, -50, -10);      /* far below: wants depression */
  for (let i = 0; i < 100; i++) { tank.aim(high, 0.05, 2.5); tank.aim(low, 0.05, 2.5); }
  assert.ok(tank.barrel.rotation.x <= 0.35 + 1e-9, 'never above 0.35 rad');
  assert.ok(tank.barrel.rotation.x >= -0.14 - 1e-9, 'never below the deck floor');
});

test('its engine can be heard from the view behind it: the tank says how big it is', () => {
  const context = boot(), THREE = context.THREE;
  vm.runInContext(fs.readFileSync(__dirname + '/../js/sounds/engine-perspective.js', 'utf8'), context);
  const tank = context.RC.models.armyTank.create({ pos: new THREE.Vector3(0, 0, 0) });
  const size = tank.group.userData.size;
  assert.ok(size.x > 3 && size.z > 6 && size.height > 2, JSON.stringify(size));
  const heard = context.RC.enginePerspective.from({ position: new THREE.Vector3(0, 5, 12) }, tank.group);
  for (const name of ['outlet', 'intake', 'block']) {
    assert.ok(heard.gain[name] > 0 && heard.hz[name] > 0, name + ' is ' + heard.gain[name]);
  }
  assert.strictEqual(heard.cabin, 0);
});
