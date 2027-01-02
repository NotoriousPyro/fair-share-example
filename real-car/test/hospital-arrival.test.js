/* node --test — the scene at the hospital moves the car to the entrance, and
 * whoever drives it comes along in the seat. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

test('the driver sits in the car at the entrance, seen from outside', () => {
  const car = new THREE.Vector3(3, 0, 20), figure = new THREE.Vector3(3, 0, 20);
  const keys = {};
  let mode = 'cockpit', seenIn = null, state = 'play';
  const element = () => ({ style: {}, appendChild() {}, addEventListener() {}, setAttribute() {} });
  const game = { console, THREE, innerWidth: 1280, innerHeight: 720,
    document: { body: element(), createElement: element, getElementById: () => null, addEventListener() {} },
    addEventListener: (name, f) => { keys[name] = f; }, removeEventListener() {} };
  game.window = game;
  const model = () => ({ root: new THREE.Group(), transfer() {}, wheelTo() {}, update() {}, dispose() {} });
  game.RC = {
    lan: { role: null, id: 0, peers: [], on() {}, send() {} },
    interactPrompt: { watch: () => () => false },
    app: { getState: () => state, setState: s => { state = s; } },
    save: { load: () => ({ introSeen: false }), markIntroSeen() {} },
    data: { missions: { intro: { cards: [] } },
      pois: { hospital: { x: 0, z: 20, radius: 14, building: { x: 0, z: 0 } } } },
    minimap3d: { destinations: () => [{ id: 'hospital', x: 0, z: 10 }] },
    models: { patientStretcher: { create: model }, ambulanceCrew: { create: model } },
    camera: { camera: new THREE.PerspectiveCamera(), getMode: () => mode, setMode: m => { mode = m; } },
    car: { state: { pos: car, speed: 0 }, reset: at => car.set(at.x, 0, at.z), setCockpitView() {},
      groundHeight: () => 0 },
    player: { state: { mode: 'driving', pos: figure },
      update() { figure.copy(car); seenIn = mode; } },
    hud: { setTarget() {}, clearTarget() {}, show() {} }, world: { graph: { nodes: {}, edges: [] } }
  };
  vm.createContext(game);
  ['mission-rules', 'missions'].forEach(name =>
    vm.runInContext(fs.readFileSync(path.join(__dirname, `../js/${name}.js`), 'utf8'), game));
  game.RC.missions.init(new THREE.Scene());
  game.RC.missions.update(0.016, game.RC.car.state);
  assert.strictEqual(state, 'intro', 'the scene plays');
  assert.notDeepStrictEqual(car.toArray(), [3, 0, 20], 'the car stands at the entrance');
  assert.deepStrictEqual(figure.toArray(), car.toArray(), 'and the driver in it');
  assert.strictEqual(seenIn, 'chase', 'as from outside, whole');

  keys.keydown({ code: 'Enter', preventDefault() {} });
  assert.strictEqual(state, 'play');
  assert.strictEqual(mode, 'cockpit', 'back behind the wheel');
});
