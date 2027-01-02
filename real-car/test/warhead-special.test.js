/* node --test — the warhead's flash wrecks what flies near it, and spares
 * craft and pilot each by their own switch. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function game({ invincible = false, protectedCraft = false } = {}) {
  const log = { deaths: 0, falls: [], police: 0 };
  const element = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} },
    appendChild() {}, addEventListener() {}, setAttribute() {}, getElementById: element });
  const RC = {
    core: { scene: new THREE.Scene(), input: { keys: {}, touch: {} } },
    camera: { camera: new THREE.PerspectiveCamera(), leaveAircraft() {} },
    car: { groundHeight: () => 0 },
    carFirefx: { burnt: () => ({ group: new THREE.Group() }), remove() {} },
    jetWreck: { launch: craft => log.falls.push(craft.mesh), clear() {} },
    audio: { engine() {} }, app: { getState: () => 'play', die() { log.deaths++; } },
    player: { state: { mode: 'foot', pos: new THREE.Vector3(), heading: 0, speed: 0 }, hideBody() {} },
    police: { report() {} },
    cheats: { invincible, protectsVehicle: () => protectedCraft,
      escape: at => new THREE.Vector3(at.x + 10, 0, at.z) },
    data: { inputMap: { keys: { enterExit: ['KeyF'], camera: [] } } }
  };
  const window = { RC, dispatchEvent() {}, addEventListener() {}, matchMedia: () => ({ matches: true }) };
  const context = { window, RC, THREE, document: Object.assign(element(), { createElement: element,
    head: element(), body: element() }), performance, CustomEvent: class {} };
  vm.createContext(context);
  ['warhead-impact', 'warhead-special', 'flight'].forEach(name =>
    loadScript.run(fs.readFileSync(__dirname + '/../js/' + name + '.js', 'utf8'), context));
  const craft = (y, z) => {
    const mesh = new THREE.Group();
    mesh.userData.mount = { door: new THREE.Vector3() };
    mesh.position.set(0, y, z || 0);
    return RC.flight.add('heli', mesh);
  };
  return { RC, log, craft, flash: () => RC.warheadImpact.strike({ x: 0, y: 1, z: 0 }) };
}

test('craft inside the zone are wrecked, one high above it is not', () => {
  const g = game();
  const near = g.craft(20), tail = g.craft(0, -155), high = g.craft(400);
  g.flash();
  assert.ok(near.burnt);
  assert.ok(tail.burnt, 'its tail reaches in though its middle does not');
  assert.ok(!high.burnt);
  assert.deepStrictEqual(g.log.falls, [near.mesh, tail.mesh]);
});

for (const invincible of [false, true]) {
  for (const protectedCraft of [false, true]) {
    test(`a pilot: invincible ${invincible}, vehicle damage off ${protectedCraft}`, () => {
      const g = game({ invincible, protectedCraft });
      const c = g.craft(0);
      assert.ok(g.RC.flight.board('heli'));
      c.mesh.position.y = 15;
      g.flash();
      assert.strictEqual(!!c.burnt, !protectedCraft);
      assert.strictEqual(g.log.deaths, invincible ? 0 : 1);
      assert.strictEqual(g.RC.flight.active(), invincible && protectedCraft);
    });
  }
}
