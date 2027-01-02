'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert/strict');

const listeners = {};
const element = () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {},
  addEventListener() {}, setAttribute() {} });
global.window = global;
global.document = { createElement: element, getElementById: element, head: element(), body: element() };
global.addEventListener = (type, run) => { listeners[type] = run; };
global.matchMedia = () => ({ matches: true });
global.THREE = require('../js/vendor/three.min.js');

let solids = [];
global.RC = {
  core: { scene: new THREE.Scene(), input: { keys: {}, touch: {} } },
  camera: { camera: new THREE.PerspectiveCamera() },
  car: { groundHeight: () => 0, solidsNear: () => solids },
  audio: { engine() {} },
  app: { getState: () => 'play' },
  player: { state: { mode: 'foot', pos: new THREE.Vector3() }, hideBody() {} },
  police: { report() {} },
  buildingDamage: { covers: () => false },
  data: { inputMap: { keys: { camera: ['KeyZ'], enterExit: ['KeyF'] } } }
};
require('../js/rotor-strike.js');
require('../js/flight.js');

const mesh = new THREE.Group();
Object.assign(mesh.userData, { police: true, mount: { door: new THREE.Vector3() },
  cockpit: new THREE.Vector3(0, 1.5, -1) });
const craft = RC.flight.add('heli', mesh);
const eye = RC.camera.camera.position;
const frame = () => RC.flight.look(craft, 1 / 60);
const press = (code) => listeners.keydown({ code });
RC.flight.board('police');

test('the police helicopter is seen from straight behind', () => {
  mesh.position.set(10, 20, 30);
  RC.flight.watch(craft);
  assert.ok(Math.abs(eye.x - 10) < 0.01, 'off to the side by ' + (eye.x - 10));
  assert.ok(eye.z - 30 > 13, 'behind the tail');
});

test('back from the cockpit the view is behind at once', () => {
  mesh.position.set(0, 20, 0);
  RC.flight.watch(craft);
  press('KeyZ');
  frame();
  mesh.position.set(0, 20, -50);
  frame();
  press('KeyZ');
  frame();
  assert.ok(Math.abs(eye.z - (-50 + 14)) < 0.01, 'still catching up at ' + eye.z);
});

test('a building in the way raises the view, without moving it aside', () => {
  mesh.position.set(0, 0, 0);
  RC.flight.watch(craft);
  const open = eye.clone();
  const wall = Object.assign(new THREE.Group(), { name: 'airportHangar' });
  wall.userData.size = { height: 12 };
  solids = [{ obj: wall, x: 0, z: 10, hx: 12, hz: 2, cos: 1, sin: 0 }];
  RC.flight.watch(craft);
  solids = [];
  assert.equal(eye.x, open.x);
  assert.equal(eye.z, open.z);
  assert.ok(eye.y > 12, 'looks over the roof from ' + eye.y);
});

/* the police pad: a hangar behind the tail and to the left, its arched roof
   twice as high as the walls its size tells of */
test('beside a hangar the view steps out to where the whole helicopter is clear', () => {
  const hangar = new THREE.Group();
  hangar.name = 'airportHangar';
  hangar.userData.size = { height: 7 };
  const roof = new THREE.Mesh(new THREE.BoxGeometry(25, 14, 18));
  roof.position.set(-11, 7, 20);
  hangar.add(roof);
  mesh.position.set(0, 0, 0);
  solids = [{ obj: hangar, x: -11, z: 20, hx: 12.5, hz: 9, cos: 1, sin: 0 }];
  RC.flight.watch(craft);
  solids = [];
  hangar.updateMatrixWorld(true);
  for (const z of [0, 6]) {                    /* the cabin and the tail */
    const from = new THREE.Vector3(0, 1.8, z), line = eye.clone().sub(from);
    const hit = new THREE.Raycaster(from, line.clone().normalize(), 0, line.length()).intersectObject(roof);
    assert.equal(hit.length, 0, 'the hangar hides it at ' + z + ', seen from ' + eye.toArray().map(Math.round));
  }
  assert.ok(eye.y < 10, 'no need to climb: ' + eye.y);
});
