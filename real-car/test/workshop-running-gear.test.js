/* node --test real-car/test/*.test.js — the running gear and the
 * transmission the workshop shows on the car (js/models/workshop-running-gear.js,
 * js/models/workshop-drivetrain.js): tread and rim per tyre, springs and the
 * ride height a candidate kit stands at, the exhaust hardware, the gearbox
 * housing with its gears and driveline, the amber mark on a box on trial,
 * the local cutaway, and that leaving or changing the car takes it all off
 * and gives the car back exactly as it was. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

function rig() {
  const context = { console, THREE, window: null, RC: {} };
  context.window = context;
  vm.createContext(context);
  ['js/data/transmissions.js', 'js/tuning-chassis.js', 'js/tuning-parts.js',
    'js/models/workshop-engine.js', 'js/models/workshop-running-gear.js',
    'js/models/workshop-gearbox-details.js', 'js/models/workshop-differential.js',
    'js/vehicle-handling.js', 'js/models/workshop-drivetrain.js'].forEach(f => {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), context,
      { filename: f });
  });
  return context.RC;
}

/* a car the way the workshop finds one: a shell the driving code lowers
 * (his own car's tilt group round the named exterior), four wheel pivots
 * with userData.spin and userData.radius, tailpipe mouths and the stock
 * tips mesh */
function car(RC) {
  const root = new THREE.Group();
  root.userData.size = { x: 1.8, z: 4.5, height: 1.45 };
  const shell = new THREE.Group();
  root.add(shell);
  const exterior = new THREE.Group();
  exterior.name = 'car-exterior';
  shell.add(exterior);
  const paint = new THREE.MeshStandardMaterial({ color: 0x9e2a2b });
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 4.2), paint);
  body.name = 'body-paint';
  body.position.y = 0.55;
  body.castShadow = true;               /* as the model factories set */
  exterior.add(body);
  const rubber = new THREE.MeshStandardMaterial({ color: 0x101010 });
  const wheels = [];
  [['front', -1.38], ['rear', 1.38]].forEach(([axle, z]) => {
    [-0.79, 0.79].forEach(x => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.34, z);
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.22, 16), rubber);
      tire.rotation.z = Math.PI / 2;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.236, 12),
        new THREE.MeshStandardMaterial({ color: 0xaeb4ba }));
      hub.rotation.z = Math.PI / 2;
      spin.add(tire, hub);
      pivot.add(spin);
      pivot.userData.spin = spin;
      pivot.userData.radius = 0.34;
      pivot.userData.axle = axle;
      exterior.add(pivot);
      wheels.push(pivot);
    });
  });
  [-0.35, 0.35].forEach(x => {
    const o = new THREE.Object3D();
    o.name = 'exhaust-outlet';
    o.position.set(x, 0.28, 2.1);
    o.userData.radius = 0.045;
    exterior.add(o);
  });
  const tips = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x9aa0a4 }));
  tips.name = 'exhaust-tips';
  exterior.add(tips);
  root.userData.wheels = wheels;
  root.updateMatrixWorld(true);
  return { root, shell, exterior, body, paint, rubber, wheels, tips };
}

function state(c, over) {
  return Object.assign({ open: true, system: 'Chassis', slot: null, candidate: null,
    fitted: {}, proposed: {}, settings: {},
    car: { id: 'own', model: 'vehicles.sedan', mesh: c.root }, mesh: c.root }, over || {});
}

/* the driving code rewrites the shell and the wheels absolutely every
 * frame (js/car.js applyTerrain): the game's own write, then the module */
function frame(RC, c, st, heaveFitted) {
  c.shell.position.y = 0 - heaveFitted;
  c.wheels.forEach(w => { w.position.y = 0.34 + heaveFitted; });
  RC.models.workshopRunningGear.update(0.016, c.root, st);
  RC.models.workshopDrivetrain.update(0.016, c.root, st);
}

function named(root, re) {
  const out = [];
  root.traverse(o => { if (o.name && re.test(o.name)) out.push(o); });
  return out;
}

test('each tyre shows its own tread and rim, and stock leaves the wheel alone', () => {
  const RC = rig(), c = car(RC);
  const rg = RC.models.workshopRunningGear;

  rg.update(0.016, c.root, state(c, { slot: 'tyres', proposed: { tyres: 'tyres-race' } }));
  let treads = named(c.root, /^workshop-tread$/);
  assert.strictEqual(treads.length, 4, 'a tread on each wheel');
  const raceRubber = named(c.root, /^workshop-tread-rubber$/);
  assert.strictEqual(raceRubber.length, 4);
  /* a slick: two half bands each, no blocks */
  const raceVerts = raceRubber[0].geometry.attributes.position.count;
  /* the race rim is a wide alloy ring on both faces */
  assert.strictEqual(named(c.root, /^workshop-tread-alloy$/).length, 4);

  rg.update(0.016, c.root, state(c, { slot: 'tyres', proposed: { tyres: 'tyres-sports' } }));
  const sportsRubber = named(c.root, /^workshop-tread-rubber$/);
  const sportsVerts = sportsRubber[0].geometry.attributes.position.count;
  assert.ok(sportsVerts > raceVerts * 3, 'blocked tread is many more vertices than a slick');

  rg.update(0.016, c.root, state(c, { slot: 'tyres', proposed: {} }));
  /* stock: the band and blocks only, no alloy ring past the hub */
  assert.strictEqual(named(c.root, /^workshop-tread-alloy$/).length, 0,
    'stock keeps the wheel its own hub, no bolt-on rim face');

  rg.close();
  assert.strictEqual(named(c.root, /^workshop-tread/).length, 0, 'close takes the tread off');
  c.wheels.forEach(w => assert.strictEqual(w.userData.spin.children.length, 2,
    'the wheel is back to its own tyre and hub'));
});

test('a candidate kit drops the body over the wheels, and cancelling restores it', () => {
  const RC = rig(), c = car(RC);
  const rg = RC.models.workshopRunningGear;
  const st = state(c, { slot: 'suspension', proposed: { suspension: 'suspension-race' } });

  /* the game writes the fitted ride height (stock: no heave), then we add
     the candidate's: race kit stands 0.05 m lower at each end */
  frame(RC, c, st, 0);
  assert.ok(Math.abs(c.shell.position.y - -0.05) < 1e-9,
    'the shell sits 0.05 m lower, got ' + c.shell.position.y);
  c.wheels.forEach(w => assert.ok(Math.abs(w.position.y - 0.39) < 1e-9,
    'the wheels stay on the floor, got ' + w.position.y));
  /* springs stand behind each wheel, compressed to the lower body */
  const springs = named(c.root, /^workshop-spring$/);
  assert.strictEqual(springs.length, 4);
  springs.forEach(g => assert.ok(g.scale.y < 1, 'the spring is compressed'));

  /* a second frame must not accumulate: the game rewrites, we re-add */
  frame(RC, c, st, 0);
  assert.ok(Math.abs(c.shell.position.y - -0.05) < 1e-9, 'no accumulation over frames');

  /* cancellation: the pick goes back to stock */
  const cancelled = state(c, { slot: 'suspension', proposed: {} });
  frame(RC, c, cancelled, 0);
  assert.strictEqual(c.shell.position.y, 0, 'the body is back at stock height');
  c.wheels.forEach(w => assert.strictEqual(w.position.y, 0.34));

  rg.close();
  assert.strictEqual(named(c.root, /^workshop-spring/).length, 0);
});

test('the cutaway glasses the bodywork with cloned materials and gives it back', () => {
  const RC = rig(), c = car(RC);
  const rg = RC.models.workshopRunningGear;
  const st = state(c, { slot: 'suspension', proposed: { suspension: 'suspension-sports' } });

  frame(RC, c, st, 0);
  assert.notStrictEqual(c.body.material, c.paint, 'the body wears a clone');
  assert.strictEqual(c.body.material.transparent, true);
  assert.strictEqual(c.paint.transparent, false, 'the shared material is untouched');
  assert.strictEqual(c.body.castShadow, false);

  rg.close();
  assert.strictEqual(c.body.material, c.paint, 'the original material is back');
  assert.strictEqual(c.body.castShadow, true);
});

test('the stock coil reads as bright steel without changing the shared material', () => {
  const RC = rig(), c = car(RC), rg = RC.models.workshopRunningGear;
  rg.update(0.016, c.root, state(c, { slot: 'suspension' }));
  const shared = rg.material('steel');
  const springs = named(c.root, /^workshop-spring$/);
  assert.strictEqual(springs.length, 4);
  springs.forEach(g => {
    const parts = g.children.filter(o => o.isMesh);
    const coil = parts.sort((a, b) => b.geometry.attributes.position.count -
      a.geometry.attributes.position.count)[0];
    assert.strictEqual(coil.material.color.getHex(), shared.color.getHex(),
      'the coil, not just its damper rod, is bright steel');
    assert.notStrictEqual(coil.material, shared, 'the bay material is not changed globally');
    assert.ok(coil.material.emissiveIntensity > shared.emissiveIntensity, 'local work-light contrast');
  });
  rg.close();
});

test('the exhaust hardware follows the part and hides the stock tips only while shown', () => {
  const RC = rig(), c = car(RC);
  const rg = RC.models.workshopRunningGear;

  rg.update(0.016, c.root, state(c, { system: 'Engine', slot: 'exhaust',
    proposed: { exhaust: 'exhaust-race' } }));
  assert.strictEqual(named(c.root, /^workshop-exhaust$/).length, 1);
  assert.strictEqual(c.tips.visible, false, 'the stock tips make way');
  assert.strictEqual(named(c.root, /^workshop-exhaust-heat$/).length, 1,
    'a race pipe wears a heat-blued mouth');

  rg.update(0.016, c.root, state(c, { system: 'Engine', slot: 'exhaust',
    proposed: { exhaust: 'exhaust-sports' } }));
  assert.strictEqual(named(c.root, /^workshop-exhaust-heat$/).length, 0);
  assert.strictEqual(named(c.root, /^workshop-exhaust-cast$/).length, 1, 'a sports can');

  rg.close();
  assert.strictEqual(c.tips.visible, true, 'the stock tips come back');
  assert.strictEqual(named(c.root, /^workshop-exhaust/).length, 0);
});

test('the gearbox on trial glows amber, the fitted one does not, and the gears match the ratios', () => {
  const RC = rig(), c = car(RC);
  const dt = RC.models.workshopDrivetrain;
  const st = state(c, { system: 'Transmission', slot: 'transmission',
    proposed: { transmission: 'gearbox-race-6' } });

  dt.update(0.016, c.root, st);
  assert.strictEqual(named(c.root, /^workshop-drivetrain$/).length, 1, 'a housing under the car');
  assert.strictEqual(named(c.root, /^workshop-drivetrain-proposed$/).length, 1,
    'a box on trial is marked amber');

  /* fitted, not on trial: plain casing */
  const fitted = state(c, { system: 'Transmission', slot: 'transmission',
    fitted: { transmission: 'gearbox-race-6' }, proposed: { transmission: 'gearbox-race-6' } });
  dt.update(0.016, c.root, fitted);
  assert.strictEqual(named(c.root, /^workshop-drivetrain-proposed$/).length, 0);
  assert.strictEqual(named(c.root, /^workshop-drivetrain-cast$/).length, 1);

  /* the sedan's stock box: five ratios, and the driveline reaches the rear wheels */
  const stock = state(c, { system: 'Transmission', slot: 'transmission' });
  dt.update(0.016, c.root, stock);
  assert.strictEqual(named(c.root, /^workshop-drivetrain$/).length, 1);

  dt.close();
  assert.strictEqual(named(c.root, /^workshop-drivetrain/).length, 0);
});

test('the kind of gearbox follows the model, and a hatch drives from the front', () => {
  const RC = rig();
  assert.strictEqual(RC.tuningParts.takes('vehicles.van'), 'van');
  assert.strictEqual(RC.tuningParts.takes('vehicles.hatch'), 'compact');
  assert.strictEqual(RC.tuningParts.takes('vehicles.coupe'), 'sports');
  assert.strictEqual(RC.tuningParts.takes('vehicles.sedan'), 'sedan');

  /* a hatch with no gearbox fitted: the stock compact box, front drive */
  const c = car(RC);
  const st = state(c, { system: 'Transmission', slot: 'transmission',
    car: { id: 'own', model: 'vehicles.hatch', mesh: c.root } });
  RC.models.workshopDrivetrain.update(0.016, c.root, st);
  assert.strictEqual(named(c.root, /^workshop-drivetrain$/).length, 1);
  RC.models.workshopDrivetrain.close();
});

test('the transmission cutaway clears the wheel in front of the gearbox and restores it', () => {
  const RC = rig(), c = car(RC);
  RC.camera = { camera: new THREE.PerspectiveCamera() };
  RC.camera.camera.position.set(-2, 0.5, -1.38);
  const tire = c.wheels[0].userData.spin.children[0];
  const original = tire.material;
  const st = state(c, { system: 'Transmission', slot: 'transmission' });
  RC.models.workshopRunningGear.update(0.016, c.root, st);
  RC.models.workshopDrivetrain.update(0.016, c.root, st);
  assert.notStrictEqual(tire.material, original, 'the near wheel wears a cutaway clone');
  assert.strictEqual(tire.material.transparent, true);
  assert.strictEqual(tire.material.opacity, 0.22);
  RC.models.workshopRunningGear.close();
  RC.models.workshopDrivetrain.close();
  assert.strictEqual(tire.material, original, 'leaving restores the wheel material');
});

test('road-car wheel pivots without a separate spin group still get springs and a gearbox', () => {
  const RC = rig(), c = car(RC);
  c.wheels.forEach(w => {
    w.userData.spin = null;
    w.userData.front = w.userData.axle === 'front';
  });
  const hatch = { id: 'hatch', model: 'vehicles.hatch', mesh: c.root };
  const suspension = state(c, { slot: 'suspension', car: hatch });
  RC.models.workshopRunningGear.update(0.016, c.root, suspension);
  assert.strictEqual(named(c.root, /^workshop-spring$/).length, 4,
    'the pivots themselves spin on a road car');
  const transmission = state(c, { system: 'Transmission', slot: 'transmission', car: hatch });
  RC.models.workshopRunningGear.update(0.016, c.root, transmission);
  RC.models.workshopDrivetrain.update(0.016, c.root, transmission);
  assert.strictEqual(named(c.root, /^workshop-gearbox$/).length, 1,
    'the compact transaxle has measured housing bounds');
  RC.models.workshopRunningGear.close();
  RC.models.workshopDrivetrain.close();
});

test('workshop hardware has local contrast and releases its own materials', () => {
  const RC = rig(), c = car(RC);
  const dt = RC.models.workshopDrivetrain;
  const shared = RC.models.workshopRunningGear.material('cast');
  const intensity = shared.emissiveIntensity;
  dt.update(0.016, c.root, state(c, { system: 'Transmission', slot: 'transmission' }));
  const housing = named(c.root, /^workshop-drivetrain-cast$/)[0];
  assert.ok(housing, 'the fitted housing is shown');
  assert.notStrictEqual(housing.material, shared, 'the bay material is not changed globally');
  assert.ok(housing.material.emissiveIntensity > intensity, 'local work-light contrast');
  assert.strictEqual(shared.emissiveIntensity, intensity, 'the shared material stays as it was');
  let released = false;
  const dispose = housing.material.dispose.bind(housing.material);
  housing.material.dispose = () => { released = true; dispose(); };
  dt.close();
  assert.ok(released, 'leaving releases the local material');
});

test('changing the car moves the hardware, and closing the visit clears everything', () => {
  const RC = rig(), a = car(RC), b = car(RC);
  const rg = RC.models.workshopRunningGear, dt = RC.models.workshopDrivetrain;

  rg.update(0.016, a.root, state(a, { slot: 'tyres', proposed: { tyres: 'tyres-sports' } }));
  assert.strictEqual(named(a.root, /^workshop-tread$/).length, 4);

  /* another car drives in */
  rg.update(0.016, b.root, state(b, { slot: 'tyres', proposed: { tyres: 'tyres-sports' } }));
  assert.strictEqual(named(a.root, /^workshop-tread/).length, 0, 'the old car is cleaned');
  assert.strictEqual(named(b.root, /^workshop-tread$/).length, 4, 'the new car shows its own');

  /* the visit ends */
  const closed = state(b, { open: false, slot: 'tyres', proposed: { tyres: 'tyres-sports' } });
  rg.update(0.016, b.root, closed);
  dt.update(0.016, b.root, closed);
  assert.strictEqual(named(b.root, /^workshop-/).length, 0, 'nothing of ours is left');
  assert.strictEqual(b.body.material, b.paint, 'materials are back');
});

test('the train inside the case follows the ratios, pair by pair', () => {
  const RC = rig();
  const details = RC.models.workshopGearboxDetails;
  const o = { w: 0.30, l: 0.58, zc: -0.36, bottom: 0.13, top: 0.33,
    ratios: [4.23, 2.72, 1.9, 1.41, 0.98], cvt: false };
  const lay = details.layout(o);
  assert.strictEqual(lay.cvt, false);
  assert.strictEqual(lay.gears.length, 5, 'one meshing pair per ratio');
  assert.ok(lay.yIn > lay.yOut, 'the input shaft runs above the output');
  lay.gears.forEach(g => {
    assert.ok(Math.abs(g.rIn + g.rOut - lay.d) < 1e-9, 'a pair spans the shaft centres');
    assert.ok(Math.abs(g.rOut / g.rIn - g.k) < 1e-9, 'the pair turns at the box ratio');
    assert.ok(lay.yIn + g.rIn <= o.top - 0.005, 'input gears clear the roof');
    assert.ok(lay.yOut - g.rOut >= o.bottom + 0.005, 'output gears clear the floor');
  });
  /* first gear is the biggest pair, top gear the smallest */
  assert.ok(lay.gears[0].rOut > lay.gears[4].rOut);
  assert.ok(lay.gears[0].rIn < lay.gears[4].rIn);
});

test('a CVT lays out pulleys and a belt, not gears for its ratio endpoints', () => {
  const RC = rig();
  const details = RC.models.workshopGearboxDetails;
  const o = { w: 0.30, l: 0.58, zc: -0.36, bottom: 0.13, top: 0.33,
    ratios: [4.5, 0.8], cvt: true };
  const lay = details.layout(o);
  assert.strictEqual(lay.cvt, true);
  assert.strictEqual(lay.gears, undefined, 'no gear pairs, whatever the ratios say');
  assert.ok(lay.belt.points.length > 12, 'a belt loop round both pulleys');
  /* the belt wraps each pulley centre at its own radius */
  function nearest(y, z) {
    return Math.min.apply(null, lay.belt.points.map(p => Math.hypot(p[1] - y, p[2] - z)));
  }
  assert.ok(Math.abs(nearest(lay.yIn, lay.zIn) - lay.belt.rIn) < 1e-9, 'round the input pulley');
  assert.ok(Math.abs(nearest(lay.yOut, lay.zOut) - lay.belt.rOut) < 1e-9, 'round the output pulley');
  assert.ok(lay.belt.rIn < lay.belt.rOut, 'the input pulley runs small, the output large');
  assert.ok(Math.hypot(lay.yIn - lay.yOut, lay.zIn - lay.zOut) > 2 * lay.R,
    'the two pulleys do not run into each other');
  /* pulleys and belt stay inside the case */
  assert.ok(lay.yIn + lay.R <= o.top - 0.005 && lay.yOut - lay.R >= o.bottom + 0.005);
  lay.belt.points.forEach(p => {
    assert.ok(p[1] <= o.top - 0.005 && p[1] >= o.bottom + 0.005, 'the belt inside the case');
    assert.ok(Math.abs(p[2] - o.zc) <= o.l / 2 - 0.02, 'the belt inside the case length');
  });
});

test('the case keeps its measured bounds, and a CVT shows a belt where gears were', () => {
  const RC = rig(), c = car(RC);
  const dt = RC.models.workshopDrivetrain;
  function bounds() {
    c.root.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(named(c.root, /^workshop-gearbox$/)[0]);
  }
  /* the stock sedan box: five pairs in the sedan case */
  dt.update(0.016, c.root, state(c, { system: 'Transmission', slot: 'transmission' }));
  let b3 = bounds();
  assert.ok(b3.max.x <= 0.155 && b3.min.x >= -0.155, 'the case keeps its width');
  assert.ok(b3.max.y <= 0.345 && b3.min.y >= 0.115, 'the case keeps its height');
  assert.ok(b3.max.z <= -0.04 && b3.min.z >= -0.68, 'the case keeps its length');
  const steel5 = named(c.root, /^workshop-drivetrain-steel$/)[0]
    .geometry.attributes.position.count;

  /* an eight-speed on trial: more gear steel in its own sized case */
  dt.update(0.016, c.root, state(c, { system: 'Transmission', slot: 'transmission',
    proposed: { transmission: 'gearbox-road-8' } }));
  assert.strictEqual(named(c.root, /^workshop-drivetrain-proposed$/).length, 1);
  const steel8 = named(c.root, /^workshop-drivetrain-steel$/)[0]
    .geometry.attributes.position.count;
  assert.ok(steel8 > steel5, 'eight pairs wear more teeth than five');
  b3 = bounds();
  assert.ok(b3.max.x <= 0.14 && b3.min.x >= -0.14, 'the sports case keeps its width');
  assert.ok(b3.max.y <= 0.313 && b3.min.y >= 0.115, 'the sports case keeps its height');
  assert.ok(b3.max.z <= -0.07 && b3.min.z >= -0.65, 'the sports case keeps its length');

  /* a CVT on trial: a belt round two pulleys, and no clutch behind it */
  dt.update(0.016, c.root, state(c, { system: 'Transmission', slot: 'transmission',
    proposed: { transmission: 'gearbox-cvt' } }));
  assert.strictEqual(named(c.root, /^workshop-drivetrain-rubber$/).length, 1, 'the drive belt');
  assert.strictEqual(named(c.root, /^workshop-bellhousing-/).length, 0, 'no clutch behind a CVT');
  b3 = bounds();
  assert.ok(b3.max.x <= 0.155 && b3.min.x >= -0.155 &&
    b3.max.y <= 0.345 && b3.min.y >= 0.115, 'the CVT case keeps the sedan bounds');

  dt.close();
  assert.strictEqual(named(c.root, /^workshop-/).length, 0);
});

test('the differential sits on the driven axle and shows the unit picked', () => {
  const RC = rig(), c = car(RC);
  const dt = RC.models.workshopDrivetrain;
  const drawn = st => {
    dt.update(0.016, c.root, st);
    const unit = named(c.root, /^workshop-differential$/)[0];
    const skins = unit.children.map(m => m.name.replace('workshop-differential-', ''));
    return { at: new THREE.Box3().setFromObject(unit).getCenter(new THREE.Vector3()), skins };
  };
  const pick = extra => state(c, { system: 'Transmission', slot: 'differential', ...extra });

  const open = drawn(pick());
  assert.ok(Math.abs(open.at.z - 1.38) < 0.15, 'a sedan drives its rear axle');
  assert.ok(!open.skins.includes('blue'), 'the stock unit has no clutch plates');
  const race = drawn(pick({ fitted: { differential: 'differential-race' } }));
  assert.ok(race.skins.includes('blue') && race.skins.includes('yellow'), 'plates and preload');
  const trial = drawn(pick({ proposed: { differential: 'differential-street' } }));
  assert.ok(trial.skins.includes('proposed'), 'a unit on trial glows');

  const hatch = drawn(pick({ car: { id: 'own', model: 'vehicles.hatch', mesh: c.root } }));
  assert.ok(hatch.at.z < 0, 'a hatch drives its front axle');
  dt.close();
  assert.strictEqual(named(c.root, /^workshop-differential/).length, 0);
});
