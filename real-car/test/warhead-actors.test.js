/* node --test real-car/test/ — the warhead's flash takes the special people
 * at once: officers on foot, the return-fire officer, the officer making an
 * arrest, the cars still answering, the army's units and the seated crews. */
const test = require('./helpers/test.js'), assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const loadScript = require('./helpers/load-script.js');

function load() {
  const game = { Math, Infinity };
  game.window = game;
  vm.createContext(game);
  const THREE = require('../js/vendor/three.min.js');
  game.THREE = THREE;
  const scene = new THREE.Scene();
  const calls = { strike: [], fire: [], units: [] };
  const footOfficers = [], cruisers = [], units = [];
  let fireRoot = null, arrestRoot = null;
  game.RC = {
    core: { scene },
    traffic: { vehicles: [], wrecks: [] },
    police: {
      get footOfficers() { return footOfficers; },
      get cruisers() { return cruisers; },
      /* dropFootOfficer removes him from the list and puts him down */
      strikeOfficer: (f, dx, dz) => {
        calls.strike.push([f, dx, dz]);
        const i = footOfficers.indexOf(f);
        if (i >= 0) footOfficers.splice(i, 1);
        f.officerDown = true;
      },
      fireOfficerRoot: () => fireRoot,
      downFireOfficer: (dx, dz) => { calls.fire.push([dx, dz]); fireRoot = null; },
    },
    arrest: { get figure() { return arrestRoot ? { root: arrestRoot } : null; } },
    armyResponse: {
      units: units,
      struck: u => { calls.units.push(u); units.splice(units.indexOf(u), 1); },
    },
    models: {},
  };
  for (const name of ['warhead-impact', 'models/vehicle-crew', 'warhead-actors']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js', name + '.js'), 'utf8'), game);
  }
  return { game, scene, calls, footOfficers, cruisers, units,
    setFire: root => { fireRoot = root; }, setArrest: root => { arrestRoot = root; } };
}

function officer(t, x, z) {
  const root = new t.game.THREE.Group();
  root.position.set(x, 0, z);
  root.userData.victimType = 'officer';
  t.scene.add(root);
  return { x: x, z: z, officerDown: false, root: root };
}

function unit(t, x, z) {
  return { struck: false,
    tank: { state: { pos: new t.game.THREE.Vector3(x, 0, z) }, group: new t.game.THREE.Group() } };
}

/* a seat on a mesh, shown as vehicle-cabins.js shows it */
function seatAt(t, mesh, x, y, z, role) {
  const place = t.game.RC.models.vehicleCrew.seat(role, 0, true);
  place.position.set(x, y, z);
  mesh.add(place);
  mesh.crew = mesh.crew || [];
  mesh.crew.push(place);
  t.game.RC.models.vehicleCrew.show(place, true);
  return place;
}

const at = { x: 0, y: 1, z: 0 };

test('officers on foot fall away from the flash, and only inside it', () => {
  const t = load();
  const near = officer(t, 30, 0), far = officer(t, 200, 0);
  t.footOfficers.push(near, far);
  const event = t.game.RC.warheadImpact.strike(at);
  assert.equal(t.calls.strike.length, 1);
  assert.equal(t.calls.strike[0][0], near);
  assert.ok(t.calls.strike[0][1] > 0 && t.calls.strike[0][2] === 0, 'away from the blast');
  assert.ok(event.struck.indexOf(near) >= 0);
  assert.equal(far.officerDown, false);
  assert.ok(t.footOfficers.indexOf(far) >= 0);
  t.game.RC.warheadImpact.strike(at);
  assert.equal(t.calls.strike.length, 1, 'the downed do not fall twice');
});

test('the return-fire officer is put down as a shot would put him', () => {
  const t = load();
  const root = new t.game.THREE.Group();
  root.position.set(20, 0, 0);
  root.userData.victimType = 'officer';
  t.scene.add(root);
  t.setFire(root);
  const event = t.game.RC.warheadImpact.strike(at);
  assert.deepEqual(t.calls.fire, [[20, 0]]);
  assert.ok(event.struck.some(w => w.root === root));
  t.game.RC.warheadImpact.strike(at);
  assert.equal(t.calls.fire.length, 1, 'he is out now');
  const t2 = load();
  t2.game.RC.warheadImpact.strike(at);
  assert.equal(t2.calls.fire.length, 0, 'nobody out, nobody listed');
});

test('the officer making an arrest takes the same fall a shot gives him', () => {
  const t = load();
  const root = new t.game.THREE.Group();
  root.position.set(25, 0, 0);
  root.userData.victimType = 'officer';
  let shot = null;
  root.userData.onShot = info => { shot = info; };
  t.scene.add(root);
  t.setArrest(root);
  const event = t.game.RC.warheadImpact.strike(at);
  assert.equal(shot && shot.x, 25);
  assert.equal(shot && shot.z, 0, 'away from the blast, through his own lifecycle');
  assert.ok(event.struck.some(w => w.root === root));
});

test('a cruiser in the zone stops answering, one beyond it keeps its crew', () => {
  const t = load();
  const near = { x: 40, z: 0, dead: false, officerDown: false };
  const far = { x: 200, z: 0, dead: false, officerDown: false };
  const dead = { x: 50, z: 0, dead: true, officerDown: false };
  t.cruisers.push(near, far, dead);
  t.game.RC.warheadImpact.strike(at);
  assert.equal(near.officerDown, true);
  assert.equal(far.officerDown, false);
  assert.equal(dead.officerDown, false);
});

test('an army unit in the zone stops, one beyond it drives on', () => {
  const t = load();
  const near = unit(t, 60, 0), far = unit(t, 300, 0);
  t.units.push(near, far);
  const event = t.game.RC.warheadImpact.strike(at);
  assert.deepEqual(t.calls.units, [near]);
  assert.deepEqual(t.units, [far], 'the crewless one is out of the army');
  assert.ok(event.struck.some(w => w.root === near.tank.group));
});

test('seated crews are taken once, in traffic and mission vehicles alike', () => {
  const t = load();
  const VC = t.game.RC.models.vehicleCrew;
  /* a traffic ambulance: its mesh in the scene and in the traffic list */
  const mesh = new t.game.THREE.Group();
  mesh.position.set(50, 0, 0);
  t.scene.add(mesh);
  t.game.RC.traffic.vehicles.push({ mesh: mesh });
  const driver = seatAt(t, mesh, -0.46, 0.95, -0.9, 'paramedic');
  const passenger = seatAt(t, mesh, 0.46, 0.95, -0.9, 'paramedic');
  /* a mission vehicle: in the scene only, as missions.js boards it */
  const quest = new t.game.THREE.Group();
  quest.position.set(70, 0, 0);
  t.scene.add(quest);
  const medic = seatAt(t, quest, -0.46, 0.95, -0.9, 'paramedic');
  /* a parked car: the seat hidden, nobody in it now */
  const parked = new t.game.THREE.Group();
  t.scene.add(parked);
  const hidden = seatAt(t, parked, 0, 0.05, 0.05, 'civilian');
  VC.show(hidden, false);
  /* beyond the zone */
  const farMesh = new t.game.THREE.Group();
  farMesh.position.set(300, 0, 0);
  t.scene.add(farMesh);
  const farSeat = seatAt(t, farMesh, 0, 0.05, 0.05, 'civilian');

  const event = t.game.RC.warheadImpact.strike(at);
  assert.equal(driver.userData.gone, true);
  assert.equal(passenger.userData.gone, true);
  assert.equal(medic.userData.gone, true, 'the mission crew too');
  assert.equal(hidden.userData.gone, false, 'nobody was in the parked car');
  assert.equal(farSeat.userData.gone, false, 'beyond the zone');
  assert.equal(event.struck.filter(w => w.root === driver).length, 1,
    'once, though the mesh is in the scene and in the traffic list');
  assert.equal(event.struck.filter(w => w.root === driver)[0].root.userData.victimType, null,
    'a paramedic is not an officer');
  const again = t.game.RC.warheadImpact.strike(at);
  assert.equal(again.struck.length, 0, 'the dead are not taken twice');
});

test('an officer seat reports as an officer', () => {
  const t = load();
  const mesh = new t.game.THREE.Group();
  t.scene.add(mesh);
  const seat = seatAt(t, mesh, 0, 0.05, 0.05, 'officer');
  const event = t.game.RC.warheadImpact.strike(at);
  assert.equal(event.struck.filter(w => w.root === seat)[0].root.userData.victimType, 'officer');
});

test('a guest\'s own share lists none of them', () => {
  const t = load();
  t.footOfficers.push(officer(t, 30, 0));
  t.units.push(unit(t, 60, 0));
  t.cruisers.push({ x: 40, z: 0, dead: false, officerDown: false });
  const mesh = new t.game.THREE.Group();
  t.scene.add(mesh);
  seatAt(t, mesh, 0, 0.05, 0.05, 'officer');
  const event = t.game.RC.warheadImpact.strike(at, true);
  assert.equal(event.struck.length, 0);
  assert.equal(t.calls.strike.length, 0);
  assert.equal(t.calls.units.length, 0);
  assert.equal(t.cruisers[0].officerDown, false);
});
