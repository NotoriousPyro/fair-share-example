'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('a fire engine\'s roof repeaters stay seated as its body pitches and rolls', () => {
  const game = vm.createContext({ console });
  game.window = game;
  loadScript.run(read('js/vendor/three.min.js'), game);
  const THREE = game.THREE;
  game.document = { createElement: () => ({ getContext: () => ({ fillRect() {},
    createRadialGradient: () => ({ addColorStop() {} }) }) }) };

  /* a car as models/vehicles.js makes one: the lamps and skin on a body of their own */
  const group = new THREE.Group(), body = new THREE.Group();
  group.userData = { size: { x: 2.5, height: 2.2, z: 7 }, sirenActive: true };
  group.add(body);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2, 7), new THREE.MeshStandardMaterial());
  roof.position.y = 1;
  const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.3), new THREE.MeshStandardMaterial());
  beacon.name = 'red-beacon';
  beacon.position.set(-0.6, 2.2, -2.8);
  body.add(roof, beacon);

  game.RC = {
    police: { report() {} },
    data: { graph: { nodes: { a: { x: 0, z: 0 } }, edges: [] } },
    aiVehicleDamage: { mobile: () => true },
    traffic: { vehicles: [{ type: 'ambulance', x: 0, z: 0, dir: 1, edge: { a: 'a', b: 'a' }, mesh: group }] }
  };
  loadScript.run(read('js/emergency.js'), game);
  game.RC.emergency.update(0.1);
  game.RC.police.report('personHarm', { victim: 'pedestrian', x: 0, z: 0 });
  game.RC.emergency.update(0.1);
  game.RC.emergency.update(0.1);

  const rear = group.getObjectByName('rear-flasher');
  assert.ok(rear, 'a repeater on the rear roof');
  const seat = () => {
    group.updateWorldMatrix(true, true);
    return body.worldToLocal(rear.getWorldPosition(new THREE.Vector3()));
  };
  const before = seat();
  body.rotation.set(0.08, 0, -0.06);
  body.position.y = -0.05;
  assert.ok(seat().distanceTo(before) < 1e-6);
});

test('brakes light and dim the lamps of the car asked for', () => {
  const game = vm.createContext({ console });
  game.window = game;
  game.RC = {};
  loadScript.run(read('js/traffic.js'), game);
  const lamp = { name: 'taillight', isMesh: true,
    material: { emissive: {}, emissiveIntensity: 0.5, userData: {} } };
  const car = { mesh: { traverse: visit => visit(lamp) } };
  game.RC.traffic.lightBrakes(car, true);
  assert.strictEqual(lamp.material.emissiveIntensity, 1.5);
  /* taken while it was braking: its own tail level still comes back */
  game.RC.traffic.lightBrakes({ mesh: car.mesh }, false);
  assert.strictEqual(lamp.material.emissiveIntensity, 0.5);
});
