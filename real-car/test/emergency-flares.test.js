'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

/* an ambulance with a lightbar, sent to somebody who was hurt */
function dispatched() {
  const lamp = new THREE.MeshStandardMaterial({ emissiveIntensity: 1.5 });
  const mesh = new THREE.Group();
  mesh.userData.size = { x: 2, y: 2, z: 5, height: 2.5 };
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 0.3), lamp);
  bar.name = 'lightbar-red';
  mesh.add(bar);
  new THREE.Scene().add(mesh);
  const paint = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} };
  const game = vm.createContext({ console, THREE,
    document: { createElement: () => ({ getContext: () => paint }) } });
  game.window = game;
  game.RC = {
    police: { report() {} },
    data: { graph: { nodes: { a: { x: 0, z: 0 } }, edges: [] } },
    aiVehicleDamage: { mobile: () => true },
    traffic: { vehicles: [{ type: 'ambulance', x: 0, z: 0, mesh, edge: { a: 'a', b: 'a' }, dir: 1, progress: 0 }] }
  };
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js/emergency.js'), 'utf8'), game);
  game.RC.emergency.update(0.1);
  game.RC.police.report('personHarm', { victim: 'pedestrian', x: 0, z: 0 });
  game.RC.emergency.update(0.1);
  return { mesh, lamp, emergency: game.RC.emergency, glow: bar.children[0] };
}

test('the glow follows its lamp after the player has taken the siren over', () => {
  const unit = dispatched();
  assert.strictEqual(unit.glow.visible, true);
  /* what police.js does to the lamps of the car being driven */
  unit.mesh.userData.sirenActive = false;
  unit.lamp.emissiveIntensity = 0.05;
  unit.emergency.update(0.1);
  assert.strictEqual(unit.glow.visible, false, 'siren off: dark');
  unit.mesh.userData.sirenActive = true;
  unit.lamp.emissiveIntensity = 1.5;
  unit.emergency.update(0.1);
  assert.strictEqual(unit.glow.visible, true, 'on again: lit with its lamp');
});
