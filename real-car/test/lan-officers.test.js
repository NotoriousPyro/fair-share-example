/* Officers who step out of their cruisers are seen on every screen of a
 * LAN game: the host sends them in the town rows with a stable id, and
 * their falls travel as blow and pose, keyed above the guard range. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');

const population = fs.readFileSync(path.join(__dirname, '../js/lan/population.js'), 'utf8');
const falls = fs.readFileSync(path.join(__dirname, '../js/lan/npc-falls.js'), 'utf8');

function game() {
  const seats = {};
  function seat(id) {
    const on = {}, specs = {};
    const walkers = [];          /* pedestrians.walking(): host locals, guest mirrored */
    const foot = [];             /* police.footOfficers */
    const fallen = [];           /* police.fallenOfficers */
    const drawn = [];            /* people rows the guest's mirror was given */
    const scene = new THREE.Group();
    let guards = [];

    /* the officer figure as models/characters.js builds it: eleven bones,
       so his resting pose travels in two pieces of sixty numbers */
    function officerRoot(x, z, yaw) {
      const root = new THREE.Group();
      const bone = (name, parent) => {
        const b = new THREE.Bone();
        b.name = name;
        (parent || root).add(b);
        return b;
      };
      const spine = bone('spine');
      const armL = bone('arm-l', spine), armR = bone('arm-r', spine);
      bone('elbow-l', armL); bone('elbow-r', armR);
      const legL = bone('leg-l'), legR = bone('leg-r');
      const kneeL = bone('knee-l', legL), kneeR = bone('knee-r', legR);
      bone('foot-l', kneeL); bone('foot-r', kneeR);
      root.position.set(x, 0, z);
      root.rotation.y = yaw || 0;
      root.userData.onShot = () => { root.userData.shotDown = true; };
      scene.add(root);
      return root;
    }

    const lan = {
      id, role: id === 1 ? 'host' : 'guest',
      get peers() { return Object.keys(seats).map(Number).filter(o => o !== id); },
      define(type, spec) { specs[type] = spec; },
      on(type, fn) { on[type] = fn; },
      send(type, data, to) {
        const spec = specs[type];
        const clean = spec && spec.valid ? spec.valid(JSON.parse(JSON.stringify(data))) : data;
        assert.ok(clean, type + ' message passes its own valid()');
        (id === 1 ? (to ? [to] : lan.peers) : [1]).forEach(o => {
          if (seats[o] && seats[o].on[type]) seats[o].on[type](clean, id);
        });
      }
    };

    const RC = {
      lan,
      lanMotion: { player: () => ({ x: 0, z: 0, h: 0 }) },
      traffic: { vehicles: [], wrecks: [], mirror() {}, reset() {} },
      police: {
        get footOfficers() { return foot; },
        get fallenOfficers() { return fallen; },
        roadblocks: [],
        state: { wanted: 0 },
        wantedOf: () => 0, mood: () => '', response: () => ({ seat: null }),
        mirrorRoadblocks() {}, reset() {}, forget() {}
      },
      pedestrians: {
        walking: () => walkers,
        actor: () => null,
        reset() { walkers.length = 0; },
        mirror(rows) {
          drawn.length = 0;
          rows.forEach(r => drawn.push(r));
          /* the real mirror builds a walker per new row and drops the rest */
          for (let i = walkers.length - 1; i >= 0; i--) {
            if (!rows.some(r => r.id === walkers[i].net)) walkers.splice(i, 1);
          }
          rows.forEach(r => {
            if (walkers.some(w => w.net === r.id)) return;
            walkers.push({ net: r.id, officer: r.officer, down: r.down,
              x: r.x, z: r.z, root: officerRoot(r.x, r.z, r.h), id: 'lan' + r.id });
          });
        }
      },
      policeRadar: { share: () => [], remote() {} },
      airPursuit: { row: () => [], rotor: () => null, mirror() {}, mirrorRotor() {} },
      wantedLevels: { clamp: v => v },
      armyBunker: { get guards() { return guards; }, relieve() { guards = []; } },
      models: { armyBunker: { SITE: { x: 0, z: 0 } } },
      player: { state: { pos: { x: 0, z: 0 } } },
      weapons: { drop(root) { root.userData.shotDown = true; if (root.userData.onShot) root.userData.onShot({ x: 1, z: 0 }); }, knock(root) { root.userData.shotDown = true; if (root.userData.onShot) root.userData.onShot({ x: 1, z: 0 }); } },
      app: { setState() {} }
    };
    const window = { RC };
    vm.runInNewContext(population, { window, RC, THREE, performance, console });
    vm.runInNewContext(falls, { window, RC, THREE, performance, console });
    RC.lanPopulation.init();
    RC.lanFalls.init();

    const s = seats[id] = {
      on, specs, RC, walkers, foot, fallen, drawn, scene,
      get guards() { return guards; },
      tick(dt) {
        RC.lanPopulation.update(dt === undefined ? 0.2 : dt);
        RC.lanFalls.update(dt === undefined ? 0.2 : dt);
      },
      /* a police officer steps out of his cruiser here */
      exitCar(x, z, yaw) {
        const root = officerRoot(x, z, yaw);
        foot.push({ x, z, root, officerDown: false, onFoot: true });
        return root;
      },
      /* the officer falls: he leaves the foot list for the body list */
      fell(root) {
        const i = foot.findIndex(f => f.root === root);
        if (i >= 0) foot.splice(i, 1);
        root.userData.shotDown = true;
        fallen.push({ root, at: 0, dx: 1, dz: 0 });
      },
      /* the host dragged the body away */
      removeBody(root) {
        const i = fallen.findIndex(b => b.root === root);
        if (i >= 0) fallen.splice(i, 1);
        scene.remove(root);
      },
      shoot(root, info) { root.userData.onShot(info || { x: 1, z: 0, speed: 2 }); }
    };
    /* a new seat tells the others to let him in */
    Object.keys(seats).forEach(k => {
      const other = seats[k];
      if (other !== s && other.on.join) other.on.join(id);
    });
    return s;
  }
  return seat;
}

function both(host, guest, dt) { host.tick(dt); guest.tick(dt); }

test('the host sends officers out of cruisers with a stable id, and their bodies after', () => {
  const seat = game(), host = seat(1), guest = seat(2);
  const root = host.exitCar(3, 4, 0.5);
  both(host, guest);
  assert.ok(guest.drawn.length === 1, 'the guest draws the officer: ' + JSON.stringify(guest.drawn));
  const row = guest.drawn[0];
  assert.ok(row.officer && !row.down, 'he walks as an officer');
  assert.ok(Math.abs(row.x - 3) < 0.11 && Math.abs(row.z - 4) < 0.11, 'at his place');
  assert.ok(Math.abs(row.h - 0.5) < 0.002, 'with his heading');
  const id = row.id;
  both(host, guest);
  assert.ok(guest.drawn.length === 1 && guest.drawn[0].id === id, 'the same id on every send');

  /* he falls: the body keeps the same id, now marked down */
  host.fell(root);
  both(host, guest);
  assert.ok(guest.drawn.length === 1, 'the body is still drawn');
  assert.ok(guest.drawn[0].id === id && guest.drawn[0].down && guest.drawn[0].officer,
    'the same officer, down: ' + JSON.stringify(guest.drawn[0]));

  /* the host drags the body away: the guest stops drawing him */
  host.removeBody(root);
  both(host, guest);
  assert.ok(guest.drawn.length === 0, 'no stale officer on the guest');
  assert.ok(guest.walkers.length === 0, 'and no stale walker either');
});

test('a shot officer falls on the guest too, blow first, then the pose', () => {
  const seat = game(), host = seat(1), guest = seat(2);
  const root = host.exitCar(2, 1, 0);
  both(host, guest);                   /* the host watches him, the guest draws him */
  assert.ok(guest.walkers.length === 1, 'the guest mirrors the officer');
  const walker = guest.walkers[0];

  host.shoot(root, { x: 1, z: 0, speed: 2 });
  host.fell(root);
  /* the host's fall animation settles into a resting pose he can read.
     The root mark rides in the first pose piece, the last bone's mark
     in the second: both must arrive for the pose to be whole. */
  root.position.set(2.5, 0.25, 1.5);
  const hostFoot = root.getObjectByName('foot-r');
  hostFoot.position.set(0.11, 0.22, 0.33);
  hostFoot.quaternion.set(0.1, 0.2, 0.3, 0.9).normalize();
  both(host, guest);
  assert.ok(walker.root.userData.shotDown, 'the blow played on the guest');
  assert.ok(Math.abs(walker.root.position.x - 2) < 0.02, 'from where he stood');

  /* the host reads the resting pose after his fall animation and sends it */
  for (let i = 0; i < 12; i++) both(host, guest, 0.1);
  const foot = walker.root.getObjectByName('foot-r');
  assert.ok(Math.abs(foot.position.x - 0.11) < 1e-6 &&
    Math.abs(foot.position.y - 0.22) < 1e-6 &&
    Math.abs(foot.position.z - 0.33) < 1e-6,
    'the last bone, in the second piece, reached the guest: ' + foot.position.toArray().join(','));
  assert.ok(Math.abs(foot.quaternion.x - hostFoot.quaternion.x) < 1e-4 &&
    Math.abs(foot.quaternion.w - hostFoot.quaternion.w) < 1e-4, 'and his resting angle');
  assert.ok(Math.abs(walker.root.position.x - 2.5) < 1e-6 &&
    Math.abs(walker.root.position.y - 0.25) < 1e-6, 'the root mark of the first piece');
});

test('a car can tip him without a shot, and the guest still sees the fall', () => {
  const seat = game(), host = seat(1), guest = seat(2);
  const root = host.exitCar(6, 2, 0);
  both(host, guest);
  host.fell(root);                     /* no shot: the body list alone says it */
  both(host, guest);
  const walker = guest.walkers[0];
  assert.ok(walker && walker.root.userData.shotDown, 'the guest played a blow for the body');
});

test('a guest who joins mid-pursuit finds the fallen officer lying', () => {
  const seat = game(), host = seat(1), guest = seat(2);
  const root = host.exitCar(5, 5, 0);
  both(host, guest);
  host.shoot(root, { x: 0, z: 1, speed: 1 });
  host.fell(root);
  for (let i = 0; i < 12; i++) host.tick(0.1);

  const late = seat(3);                  /* joins after the fall */
  both(host, late);
  assert.ok(late.drawn.length === 1 && late.drawn[0].down, 'the late guest draws the body');
  assert.ok(late.walkers.length === 1, 'and mirrors him');
  assert.ok(late.walkers[0].root.userData.shotDown, 'and plays his fall');
});

test('the fall words take guard and officer keys and reject the rest', () => {
  const seat = game(), host = seat(1);
  const valid = host.specs.fall.valid;
  assert.ok(valid([3, 2]), 'a guard key');
  assert.ok(valid([5, 2]), 'an officer key above the guard range');
  assert.ok(valid([5, 0, 100, 200, 0, 1000, 0, 200, -1, 0]), 'a whole blow');
  assert.ok(!valid([4, 2]), 'the gap between the ranges');
  assert.ok(!valid([-1, 2]), 'a negative key');
  assert.ok(!valid([5, 0, 1]), 'a blow with too few numbers');
});

test('the officer arresting the host is seen as he stands, until the arrest ends', () => {
  const seat = game(), host = seat(1), guest = seat(2);
  const root = new THREE.Group();
  root.position.set(3, 1.2, 4);
  host.scene.add(root);
  const rig = { armR: { rotation: new THREE.Euler(0.9, 0, -0.2) } };
  host.RC.arrest = { figure: { root, rig, gun: true } };
  both(host, guest);
  const row = guest.drawn[0];
  assert.ok(guest.drawn.length === 1 && row.officer && !row.down, JSON.stringify(guest.drawn));
  assert.strictEqual(row.stance.y, 1.2);
  assert.strictEqual(row.stance.gun, true);
  assert.deepStrictEqual(Array.from(row.stance.joints.armR), [0.9, 0, -0.2]);
  host.RC.arrest.figure = null;
  both(host, guest);
  assert.strictEqual(guest.drawn.length, 0, 'gone with the arrest');
});
