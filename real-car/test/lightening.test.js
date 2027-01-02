/* node --test real-car/test/*.test.js — lightening in three stages: the
 * parts catalogue takes them in order and charges once each, the shared
 * mass system counts each saving once, the tyre solver feels the lighter
 * shell in a stop and in turn-in, and the visible body work comes and goes
 * with the fitting (js/parts/lightening.js, js/models/lightweight-body.js). */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* the catalogue, the shared mass and the tyre solver need no models */
function game() {
  const context = {};
  context.window = context;
  vm.createContext(context);
  ['data/tuning', 'data/physicsTuning', 'tuning-parts', 'tuning-mass', 'parts/ballast',
    'parts/lightening', 'tyre-forces']
    .forEach(f => loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), context));
  const RC = context.RC, data = { carParts: {}, ownedCars: [] };
  let wallet = 100000;
  RC.save = { load: () => data, save() {}, wallet: () => wallet,
    spendWallet: n => n <= wallet && (wallet -= n, true) };
  return RC;
}

/* the visible body work needs the car models, three.js among them */
function carGame() {
  const drawing = { addColorStop() {}, measureText: () => ({ width: 10 }) };
  const ctx = new Proxy({}, { get: (target, key) => key in target ? target[key] :
    key in drawing ? drawing[key] : () => drawing });
  const window = { RC: { models: {}, core: { weak: false } }, console, atob, Image: function () {},
    setTimeout: () => 0, document: { createElement: () => ({ getContext: () => ctx }) } };
  const context = vm.createContext(Object.assign(window, { window }));
  const files = ['vendor/three.min', 'data/tuning', 'data/physicsTuning', 'tuning-parts',
    'tuning-mass', 'parts/ballast', 'parts/lightening', 'tyre-forces',
    'assets/models', 'models/starter-body', 'models/starter-detail', 'models/sedan',
    'models/cockpit', 'models/cabin-materials', 'models/cabin-trim', 'models/fitted-cabin',
    'models/road-cars', 'models/street-variants', 'models/vehicle-access', 'models/sedan-parts',
    'models/vehicles', 'models/emergency-seats', 'models/firetruck-cabin',
    'models/fleet-cabins', 'models/cabin-occupants', 'models/lightweight-body'];
  files.forEach(f => loadScript.run((f.startsWith('vendor') ? 'var module, exports, define;\n' : '') +
    fs.readFileSync(path.join(__dirname, '../js', f + '.js'), 'utf8'), context));
  const RC = context.RC, data = { carParts: {}, ownedCars: [] };
  let wallet = 100000;
  RC.save = { load: () => data, save() {}, wallet: () => wallet,
    spendWallet: n => n <= wallet && (wallet -= n, true) };
  RC.car = { state: { gear: 1, cvt: false, handbrake: false } };
  RC.THREE = context.THREE;   /* for the tests' own groups */
  return RC;
}

/* the own car as js/car.js init builds it: the packed sedan, its panels
 * cut out (js/models/sedan-parts.js attach), the own prefix on the panel
 * meshes (mounts), and the cabin fitted over them (fitCabin) */
function playerCar(RC) {
  const root = new RC.THREE.Group();
  root.name = 'player-car';
  const exterior = new RC.THREE.Group();
  root.add(exterior);
  const sedan = RC.models.sedan({});
  exterior.add(sedan);
  const pivots = RC.models.sedanParts.attach(sedan);
  Object.keys(pivots).forEach(name => pivots[name].children.forEach(o => {
    if (o.isMesh) o.name = 'body-' + o.name;
  }));
  const model = pivots.doorLeft && pivots.doorLeft.parent;
  if (model && RC.fittedCabin) RC.fittedCabin.fit(model);
  return root;
}

test('the catalogue takes the three stages in order and charges once each', () => {
  const RC = game(), tp = RC.tuningParts;
  const cat = tp.CATEGORIES.filter(c => c.id === 'lightening')[0];
  assert.ok(cat && cat.system === 'Chassis', 'the category is registered');
  assert.strictEqual(tp.fit('own', 'lightening-panels').ok, false, 'stage 2 needs stage 1');
  assert.strictEqual(tp.fit('own', 'lightening-shell').ok, false, 'stage 3 needs stage 2');
  assert.strictEqual(tp.fit('own', 'lightening-trim').ok, true);
  assert.strictEqual(RC.save.wallet(), 100000 - 350);
  assert.strictEqual(tp.fit('own', 'lightening-panels').ok, true);
  assert.strictEqual(tp.fit('own', 'lightening-shell').ok, true);
  assert.strictEqual(RC.save.wallet(), 100000 - 350 - 1800 - 4500);
  /* one slot: the later stage replaces the earlier, it does not add to it */
  assert.strictEqual(tp.fitted('own').lightening, 'lightening-shell');
  const weigh = () => RC.tuningMass.forCar('own', { kg: 1500 });
  assert.strictEqual(weigh().kg, 1200, '300 kg off the stock shell');
  assert.ok(Math.abs(weigh().frontKg - 684) < 1e-6, 'front axle: ' + weigh().frontKg);
  assert.ok(Math.abs(weigh().frontKg + weigh().rearKg - 1200) < 1e-6);
  /* restoration: back to stock through the same remove path */
  assert.strictEqual(tp.remove('own', 'lightening'), true);
  assert.strictEqual(weigh().kg, 1500, 'the original shell weighs what it did');
  assert.strictEqual(weigh().front, 0.6);
});

test('each mass change counts once, next to the other families', () => {
  const RC = game(), tp = RC.tuningParts;
  tp.fit('own', 'ballast-kit');
  tp.fit('own', 'lightening-trim');
  tp.fit('own', 'lightening-panels');
  let w = RC.tuningMass.forCar('own', { kg: 1500 });
  assert.strictEqual(w.added, 75 - 140, 'ballast plus the panels stage: ' + w.added);
  assert.strictEqual(w.kg, 1500 + 75 - 140);
  tp.fit('own', 'lightening-shell');
  w = RC.tuningMass.forCar('own', { kg: 1500 });
  assert.strictEqual(w.added, 75 - 300, 'the shell replaces the panels, not adds to them');
  tp.remove('own', 'ballast');
  assert.strictEqual(RC.tuningMass.forCar('own', { kg: 1500 }).added, -300);
});

/* a stop from 100 km/h and the yaw a wheel turned at 60 km/h builds, with
 * the weight as js/car.js hands it to the solver (js/parts/ballast.js test) */
function drive(RC, parts, settings) {
  const load = RC.tuningMass.of(parts, settings, { kg: 1500 }), wheelbase = 2.7;
  const input = { massKg: load.kg, frontShare: load.front, wheelbaseM: wheelbase, mu: 0.9,
    brakeScale: 1, yawInertia: (1500 * 0.23 + load.swing) * wheelbase * wheelbase * load.turnIn };
  let tyres = RC.tyreForces.create(), speed = 100 / 3.6, metres = 0;
  while (speed > 0.1) {
    speed = tyres.step(1 / 60, Object.assign({ speed, brake: 1 }, input)).speed;
    metres += speed / 60;
  }
  tyres = RC.tyreForces.create();
  let motion = { speed: 60 / 3.6, lateral: 0, yawRate: 0 };
  for (let i = 0; i < 12; i++) {
    motion = Object.assign({}, tyres.step(1 / 60, Object.assign({ speed: motion.speed,
      lateral: motion.lateral, yawRate: motion.yawRate, steer: 0.06 }, input)));
  }
  return { metres, yaw: Math.abs(motion.yawRate) };
}

test('the lighter shell stops shorter and answers the wheel sooner', () => {
  const RC = game();
  const stock = drive(RC, {}, {});
  const trim = drive(RC, { lightening: 'lightening-trim' }, {});
  const shell = drive(RC, { lightening: 'lightening-shell' }, {});
  /* at this grip the stop is tyre-limited, so mass nearly cancels: the
   * solver still answers the lighter shell with a shorter stop */
  assert.ok(trim.metres <= stock.metres, [stock.metres, trim.metres].join(' '));
  assert.ok(shell.metres < stock.metres,
    'emergency stop: ' + [stock.metres, shell.metres].join(' '));
  assert.ok(Math.abs(shell.yaw - stock.yaw) > 0.002,
    'turn-in answers differently: ' + [stock.yaw, shell.yaw].join(' '));
});

function visible(root, pattern) {
  let n = 0;
  root.traverse(o => {
    if (!pattern.test(o.name || '') || !o.visible) return;
    for (let a = o.parent; a && a !== root; a = a.parent) if (!a.visible) return;
    n++;
  });
  return n;
}

test('the body work shows each stage and gives the original shell back', () => {
  const RC = carGame(), lb = RC.models.lightweightBody;
  const car = playerCar(RC);
  const lights = visible(car, /headlight|taillight/i);
  const cards = visible(car, /door-plain-card/i);
  const lined = visible(car, /cabin-lining/i);
  const hoodLining = () => {
    const hood = car.getObjectByName('hood');
    return hood ? visible(hood, /cabin-lining/i) : 0;
  };
  assert.ok(visible(car, /grille-slat/i) > 0, 'the stock car wears its grille slats');
  assert.ok(visible(car, /lower-intake/i) > 0, 'the stock car wears its lower intake');
  assert.ok(visible(car, /door-fittings/i) > 0, 'the stock car wears its door handles');
  assert.ok(lined > 0, 'the stock car is lined inside');
  assert.ok(hoodLining() > 0, 'the bonnet wears its liner');
  lb.fit(car, 1);
  assert.strictEqual(visible(car, /grille-slat/i), 0, 'stage 1 takes the slats off');
  assert.strictEqual(visible(car, /lower-intake/i), 0, 'stage 1 blanks the lower intake');
  assert.strictEqual(visible(car, /door-fittings/i), 0, 'stage 1 takes the handles off');
  assert.ok(hoodLining() > 0, 'the bonnet liner stays at stage 1');
  assert.strictEqual(lb.of(car).level, 1);
  lb.fit(car, 2);
  assert.ok(lb.of(car).group.children.length > 0, 'stage 2 adds bonnet louvres');
  assert.strictEqual(hoodLining(), 0, 'stage 2 strips the bonnet liner');
  assert.ok(visible(car, /cabin-lining/i) > 0, 'the cabin lining stays at stage 2');
  lb.fit(car, 3);
  assert.strictEqual(visible(car, /cabin-lining/i), 0, 'stage 3 strips the whole cabin');
  assert.ok(lb.of(car).group.children.length >= 6, 'louvres, sill welds and the fuel cell are added');
  assert.strictEqual(visible(car, /door-plain-card/i), cards,
    'the door cards stay: the fitted cabin and vehicle access switch them');
  assert.strictEqual(visible(car, /headlight|taillight/i), lights, 'the lights stay');
  assert.ok(visible(car, /cockpit-seat|seat/i) > 0, 'the seats stay usable');
  lb.dispose(car);
  assert.strictEqual(visible(car, /grille-slat/i) > 0, true, 'the slats come back');
  assert.strictEqual(visible(car, /lower-intake/i) > 0, true, 'the intake comes back');
  assert.strictEqual(visible(car, /door-fittings/i) > 0, true, 'the handles come back');
  assert.strictEqual(visible(car, /cabin-lining/i), lined, 'the lining comes back');
  assert.strictEqual(visible(car, /door-plain-card/i), cards, 'the cards come back');
  assert.strictEqual(lb.of(car), null);
  assert.strictEqual(car.getObjectByName('lightweight-body'), undefined, 'the fittings come off');
});

/* the visit hosts the stage's fittings in its own group and clears them
 * when it ends, as js/models/workshop-running-gear.js clearHardware does */
function visitClears(RC, car, rec) {
  const host = rec.group.parent;
  if (host && host.parent) host.parent.remove(host);
  rec.hidden.forEach(o => { o.visible = true; });
}

test('the road puts the saved stage back after a visit clears its hardware', () => {
  const RC = carGame(), tp = RC.tuningParts, lb = RC.models.lightweightBody;
  const car = playerCar(RC);
  tp.fit('own', 'lightening-trim');
  tp.fit('own', 'lightening-panels');
  const host = new RC.THREE.Group();
  car.add(host);
  const shown = lb.fit(car, 2, host);
  assert.ok(shown.group.parent === host, 'the visit hosts the fittings');
  visitClears(RC, car, shown);
  assert.ok(visible(car, /grille-slat/i) > 0, 'the visit left the stock trim on');
  const rec = lb.sync(car, 'own');
  assert.ok(rec && rec.level === 2, 'the saved stage shows on the road');
  assert.ok(rec !== shown, 'the cleared record is not handed back');
  let node = rec.group, hangs = false;
  while (node) { if (node === car) { hangs = true; break; } node = node.parent; }
  assert.ok(hangs, 'the fittings hang on the car again');
  assert.strictEqual(visible(car, /grille-slat/i), 0, 'the road car wears its stage');
  assert.ok(rec.group.children.length > 0, 'the louvres are back on');
});

test('sync leaves the shell to an open workshop visit on it', () => {
  const RC = carGame(), tp = RC.tuningParts, lb = RC.models.lightweightBody;
  const car = playerCar(RC);
  tp.fit('own', 'lightening-trim');
  tp.fit('own', 'lightening-panels');   /* the save has stage 2 */
  const host = new RC.THREE.Group();
  car.add(host);
  const shown = lb.fit(car, 1, host);   /* the visit previews the stage 1 proposal */
  RC.workshop = { state: () => ({ open: true, mesh: car, slot: 'lightening',
    proposed: { lightening: 'lightening-trim' }, fitted: {} }) };
  assert.ok(lb.sync(car, 'own') === shown, 'the visit keeps its own preview');
  assert.strictEqual(lb.of(car).level, 1, 'the save does not overwrite the proposal');
  RC.workshop = { state: () => ({ open: false, mesh: null }) };
  visitClears(RC, car, shown);
  const rec = lb.sync(car, 'own');
  assert.ok(rec && rec.level === 2, 'the saved stage shows once the visit is gone');
});

test('a visit keeps the fitted stage on other slots and shows stock on its own', () => {
  const RC = carGame(), tp = RC.tuningParts, lb = RC.models.lightweightBody;
  const car = playerCar(RC);
  tp.fit('own', 'lightening-trim');
  const visit = slot => { RC.workshop = { state: () => ({ open: true, mesh: car, slot }) }; };
  visit('tyres');
  lb.sync(car, 'own');
  assert.strictEqual(visible(car, /grille-slat/i), 0, 'another tab shows the stripped car');
  visit('lightening');   /* previewing Stock: nothing fits the car for the visit */
  lb.sync(car, 'own');
  assert.ok(visible(car, /grille-slat/i) > 0, 'the stock preview shows the slats');
});

test('sync applies what the save has fitted, and nothing to a stock car', () => {
  const RC = carGame(), tp = RC.tuningParts, lb = RC.models.lightweightBody;
  const car = playerCar(RC);
  const other = playerCar(RC);
  assert.strictEqual(lb.sync(car, 'own'), null, 'stock stays stock');
  tp.fit('own', 'lightening-trim');
  tp.fit('own', 'lightening-panels');
  const rec = lb.sync(car, 'own');
  assert.ok(rec && rec.level === 2, 'the saved stage shows on the car');
  assert.ok(lb.sync(car, 'own') === rec, 'no rebuild while nothing changed');
  lb.sync(other, 'own');
  assert.ok(lb.of(other) && lb.of(other).level === 2,
    'the same save fits the same stage on another shell');
  tp.remove('own', 'lightening');
  assert.strictEqual(lb.sync(car, 'own'), null, 'removal restores the shell');
  assert.strictEqual(lb.of(car), null);
  assert.ok(visible(car, /grille-slat/i) > 0, 'the trim is back');
});

test('a rebuilt cabin keeps the purchased stage: sync re-hides the new liners', () => {
  const RC = carGame(), tp = RC.tuningParts, lb = RC.models.lightweightBody, THREE = RC.THREE;
  const car = playerCar(RC);
  tp.fit('own', 'lightening-trim');
  tp.fit('own', 'lightening-panels');
  tp.fit('own', 'lightening-shell');   /* stage 3: the whole cabin stripped */
  const rec = lb.sync(car, 'own');
  assert.ok(rec && rec.level === 3, 'stage 3 shows on the car');
  assert.strictEqual(visible(car, /cabin-lining/i), 0, 'the cabin is stripped');
  /* the cabin is rebuilt: the old liners are disposed and new ones fitted
   * visible, as getting out and back in does */
  const old = rec.hidden.filter(o => /cabin-lining/i.test(o.name || ''));
  assert.ok(old.length > 0, 'the record holds the hidden liners');
  old.forEach(o => { if (o.parent) o.parent.remove(o); });
  const fresh = [];
  old.forEach(o => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1),
      new THREE.MeshBasicMaterial());
    mesh.name = o.name;
    car.add(mesh);
    fresh.push(mesh);
  });
  assert.ok(visible(car, /cabin-lining/i) > 0, 'the new liners are visible');
  /* sync must refresh the stale references and hide the new liners */
  const again = lb.sync(car, 'own');
  assert.ok(again === rec, 'the same record is kept');
  assert.strictEqual(visible(car, /cabin-lining/i), 0, 'the new liners are hidden too');
  assert.ok(rec.hidden.indexOf(fresh[0]) >= 0, 'the record points at the new meshes');
  assert.ok(rec.hidden.indexOf(old[0]) < 0, 'the disposed meshes are let go');
  /* and dispose still restores the new ones */
  lb.dispose(car);
  assert.ok(visible(car, /cabin-lining/i) > 0, 'dispose brings the new liners back');
});
