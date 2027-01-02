/* node --test real-car/test/*.test.js — visible engine-bay previews and the
 * visit's fitted/proposed hand-off. Geometry is checked by its actual vertices;
 * the look tool is used separately for composition and feel. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../js/vendor/three.min.js');
const loadScript = require('./helpers/load-script.js');

const ROOT = path.join(__dirname, '..');
function load(context, files) {
  files.forEach(file => loadScript.run(fs.readFileSync(path.join(ROOT, 'js', file), 'utf8'), context));
}
function modelGame() {
  const context = { THREE, console };
  context.window = context;
  vm.createContext(context);
  load(context, ['models/workshop-engine-detail.js', 'models/workshop-engine.js', 'models/workshop-cooling.js',
    'models/workshop-oil-cooler.js', 'models/workshop-upgrades.js',
    'models/workshop-hood.js']);
  return context;
}
function bay() {
  return { half: 0.63, cowl: -1, nose: -2, top: () => 0.22, edge: () => 0.17, side: () => 0.61 };
}
function signature(group) {
  let out = '';
  group.traverse(object => {
    if (object.isMesh && /^upgrade-/.test(object.name)) {
      out += object.name + ':' + Array.from(object.geometry.attributes.position.array).join(',') + ';';
    }
  });
  return out;
}
function car(THREE) {
  const model = new THREE.Group(), pivot = new THREE.Group();
  pivot.position.set(0, 0.2, -1);
  const skin = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.02, 1, 4, 1, 6).translate(0, 0.2, -1.5),
    new THREE.MeshBasicMaterial());
  skin.position.copy(pivot.position).negate();
  pivot.add(skin);
  model.add(pivot);
  return { model, pivot };
}

test('catalogue levels replace geometry and give each service its own anchor and outline', () => {
  const { RC } = modelGame();
  const stock = RC.models.workshopEngine.build(bay(), {}, 'intake');
  const sports = RC.models.workshopEngine.build(bay(), {
    intake: 'intake-sports', filter: 'filter-sports', manifold: 'manifold-sports', ecu: 'ecu-sports'
  }, 'ecu');
  assert.notStrictEqual(signature(stock), signature(sports), 'the parts are not just a label change');
  for (const slot of ['filter', 'intake', 'manifold', 'ecu']) {
    assert.ok(stock.userData.anchors[slot], slot + ' has a real anchor');
  }
  assert.ok(stock.userData.anchors.filter.distanceTo(stock.userData.anchors.intake) > 0.1);
  assert.ok(stock.userData.anchors.intake.distanceTo(stock.userData.anchors.manifold) > 0.1);
  assert.strictEqual(sports.userData.outline.name, 'target-ecu');
  const race = RC.models.workshopEngine.build(bay(), {
    intake: 'intake-race', filter: 'filter-race', manifold: 'manifold-race', ecu: 'ecu-race'
  }, 'filter');
  assert.notStrictEqual(signature(sports), signature(race), 'sports and race hardware differ');
  assert.strictEqual(race.userData.outline.name, 'target-filter');
});

test('turbo stages and intercoolers change the connected hardware', () => {
  const { RC } = modelGame();
  const conversion = RC.models.workshopEngine.build(bay(), { turbo: 'turbo-conversion' }, 'turbo');
  const stage = RC.models.workshopEngine.build(bay(), {
    turbo: 'turbo-conversion', stage: 'turbo-stage-3', intercooler: 'intercooler-race', pistons: 'pistons-sports'
  }, 'stage');
  assert.ok(conversion.userData.anchors.turbo);
  assert.ok(stage.userData.anchors.turbo && stage.userData.anchors.stage && stage.userData.anchors.intercooler);
  assert.notStrictEqual(signature(conversion), signature(stage));
  assert.strictEqual(stage.userData.outline.name, 'target-stage');
  const stock = RC.models.workshopEngine.build(bay(), {}, 'turbo');
  assert.ok(!stock.userData.anchors.turbo);
});

test('the charge cooler keeps its place from empty mounts to race core, ahead of the radiator', () => {
  const { RC } = modelGame();
  const built = [undefined, 'intercooler-sports', 'intercooler-race'].map(id =>
    RC.models.workshopEngine.build(bay(), id ? { intercooler: id } : {}, 'intercooler'));
  const boxes = built.map(g => g.userData.selection.intercooler.box);
  built.forEach((g, i) => {
    assert.ok(g.userData.anchors.intercooler.distanceTo(built[0].userData.anchors.intercooler) < 1e-6);
    assert.ok(boxes[i].containsPoint(g.userData.anchors.intercooler) || i === 0);
    assert.strictEqual(g.userData.selection.intercooler.face.z, -1, 'seen from the nose');
    assert.ok(boxes[i].max.z < g.userData.anchors.cooling.z, 'clear of the radiator');
    /* the outline lies on the part, not on a box round its pipes */
    const line = g.userData.outline;
    assert.strictEqual(line.name, 'target-intercooler');
    line.geometry.computeBoundingBox();
    assert.ok(boxes[i].clone().expandByScalar(1e-6).containsBox(line.geometry.boundingBox));
  });
  const size = i => boxes[i].getSize(new THREE.Vector3());
  assert.ok(size(1).y > size(0).y && size(2).y > size(1).y && size(2).x > size(1).x);
});

test('each part is outlined and measured where it was built', () => {
  const { RC } = modelGame();
  const parts = { turbo: 'turbo-conversion', stage: 'turbo-stage-2' };
  for (const slot of ['filter', 'intake', 'manifold', 'ecu', 'turbo', 'stage', 'cams', 'pistons', 'balancing']) {
    const g = RC.models.workshopEngine.build(bay(), parts, slot);
    const { box } = g.userData.selection[slot];
    assert.ok(box.clone().expandByScalar(0.03).containsPoint(g.userData.anchors[slot]), slot + ' anchor');
    assert.ok(g.userData.outline.geometry.attributes.position.count > 0, slot + ' outline');
    assert.ok(box.getSize(new THREE.Vector3()).length() < 1, slot + ' is not the whole bay');
  }
});

test('internal selections build a local section with distinct cam, piston and crank targets', () => {
  const { RC } = modelGame();
  const stock = RC.models.workshopEngine.build(bay(), {}, 'pistons');
  const upgraded = RC.models.workshopEngine.build(bay(), {
    cams: 'cams-race', pistons: 'pistons-race', balancing: 'balancing'
  }, 'cams');
  assert.strictEqual(stock.userData.cutaway, true);
  assert.strictEqual(upgraded.userData.cutaway, true);
  assert.notStrictEqual(signature(stock), signature(upgraded));
  assert.ok(upgraded.userData.anchors.cams.distanceTo(upgraded.userData.anchors.pistons) > 0.05);
  assert.ok(upgraded.userData.anchors.pistons.distanceTo(upgraded.userData.anchors.balancing) > 0.05);
  assert.strictEqual(upgraded.userData.outline.name, 'target-cams');
  const ordinary = RC.models.workshopEngine.build(bay(), {}, 'intake');
  assert.strictEqual(ordinary.userData.cutaway, false);
});

test('the bonnet refits a conversion, a higher stage, a cancelled choice and a reopen', () => {
  const context = modelGame(), { RC } = context;
  const { model, pivot } = car(THREE);
  RC.car = { panels: () => ({ hood: { pivot } }) };
  const conversion = { turbo: 'turbo-conversion' };
  RC.workshopHood.update(2, model, true, conversion, 'turbo');
  assert.ok(RC.workshopHood.anchor('turbo'));
  const staged = { turbo: 'turbo-conversion', stage: 'turbo-stage-1' };
  RC.workshopHood.update(2, model, true, staged, 'stage');
  assert.ok(RC.workshopHood.anchor('stage'));
  /* Cancelling another choice leaves the fitted conversion in place. */
  RC.workshopHood.update(2, model, true, conversion, 'intake');
  assert.ok(!RC.workshopHood.anchor('stage'));
  assert.ok(RC.workshopHood.anchor('turbo') && RC.workshopHood.anchor('intake'));
  RC.workshopHood.close();
  RC.workshopHood.update(2, model, true, staged, 'stage');
  assert.ok(RC.workshopHood.anchor('stage'), 'fitted hardware returns on the next visit');
  RC.workshopHood.update(2, model, true, {}, 'turbo');
  assert.ok(!RC.workshopHood.anchor('turbo') && !RC.workshopHood.anchor('stage'), 'removal restores stock');
  RC.workshopHood.close();
  assert.strictEqual(model.children.length, 1);
  assert.strictEqual(pivot.children.length, 1);
});

/* A small DOM is enough for the real tuning menu; no parallel purchase or
 * preview implementation is introduced for this test. */
function menuGame(wallet) {
  const ids = {};
  function node(tag) {
    const listeners = {};
    const n = {
      tagName: (tag || 'div').toUpperCase(), children: [], style: {}, className: '', innerHTML: '',
      disabled: false, type: '', scrollLeft: 0, scrollTop: 0, _text: '', _id: '',
      set textContent(value) { n._text = String(value); n.children = []; },
      get textContent() { return n._text; },
      set id(value) { n._id = value; ids[value] = n; },
      get id() { return n._id; },
      appendChild(child) { child.parent = n; n.children.push(child); return child; },
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      click() { (listeners.click || []).forEach(fn => fn({ target: n })); },
      blur() {}
    };
    return n;
  }
  const context = { console, document: { createElement: node }, innerWidth: 960, innerHeight: 540 };
  context.window = context;
  vm.createContext(context);
  load(context, ['data/tuning.js', 'data/physicsTuning.js', 'vehicle-handling.js', 'data/transmissions.js',
    'transmission.js', 'tuning-parts.js', 'tuning-engine.js', 'tuning-chassis.js', 'workshop-session.js', 'tuning-menu.js']);
  const data = { carParts: {}, ownedCars: [] };
  let money = wallet;
  context.RC.save = { load: () => data, save() {}, wallet: () => money,
    spendWallet: n => n <= money && (money -= n, true) };
  context.RC.player = { state: { mode: 'driving', car: { kind: 'own' } } };
  context.RC.workshop.set({ open: true });
  const base = { maxSpeed: context.RC.data.tuning.car.maxSpeed,
    knots: context.RC.data.tuning.car.accelCurve.map(p => p.slice()) };
  function open(system) {
    context.RC.tuningMenu.open({ system, car: () => ({ id: 'own', name: 'Your car', model: 'vehicles.sedan', mesh: null }),
      base, list: node(), actions: node(), detail: node(), onChange() {}, condition: () => 100, wear: () => null });
  }
  return { RC: context.RC, ids, open, wallet: () => money };
}

test('a failed buy cancels the proposed hardware instead of leaving it on trial', () => {
  const poor = menuGame(0);
  poor.open('Turbo');
  poor.ids['tuning-part-turbo-conversion'].click();
  assert.strictEqual(poor.ids['tuning-act'].disabled, true, 'what cannot be paid for cannot be pressed');
  /* the money goes while the button is up */
  const t = menuGame(100000);
  t.open('Turbo');
  t.ids['tuning-part-turbo-conversion'].click();
  assert.strictEqual(t.RC.workshop.state().proposed.turbo, 'turbo-conversion');
  t.RC.save.spendWallet(t.wallet());
  t.ids['tuning-act'].click();
  assert.strictEqual(t.wallet(), 0);
  assert.strictEqual(t.RC.workshop.state().candidate, null);
  assert.strictEqual(t.RC.workshop.state().proposed.turbo, undefined);
  assert.strictEqual(t.RC.tuningParts.fitted('own').turbo, undefined);
});

test('buying a conversion, cooler and stage in order, cancelling a choice and reopening keep fitted parts', () => {
  const t = menuGame(20000);
  t.open('Turbo');
  t.ids['tuning-part-turbo-conversion'].click();
  t.ids['tuning-act'].click();
  assert.strictEqual(t.RC.tuningParts.fitted('own').turbo, 'turbo-conversion');
  /* the stage waits for its cooler, and the menu says so by name */
  t.ids['tuning-slot-stage'].click();
  t.ids['tuning-part-turbo-stage-1'].click();
  assert.match(t.ids['tuning-note'].textContent, /intercooler/i);
  t.ids['tuning-act'].click();
  assert.strictEqual(t.RC.tuningParts.fitted('own').stage, undefined);
  /* the cooler first, with a cancelled choice in between */
  t.ids['tuning-slot-intercooler'].click();
  t.ids['tuning-part-intercooler-sports'].click();
  assert.strictEqual(t.RC.workshop.state().proposed.intercooler, 'intercooler-sports');
  t.ids['tuning-part-stock-intercooler'].click();
  assert.strictEqual(t.RC.workshop.state().proposed.intercooler, undefined);
  assert.strictEqual(t.RC.tuningParts.fitted('own').intercooler, undefined);
  t.ids['tuning-part-intercooler-sports'].click();
  t.ids['tuning-act'].click();
  assert.strictEqual(t.RC.tuningParts.fitted('own').intercooler, 'intercooler-sports');
  /* then the stage */
  t.ids['tuning-slot-stage'].click();
  t.ids['tuning-part-turbo-stage-1'].click();
  t.ids['tuning-act'].click();
  assert.strictEqual(t.RC.tuningParts.fitted('own').stage, 'turbo-stage-1');
  t.RC.tuningMenu.close();
  t.open('Turbo');
  assert.strictEqual(t.RC.workshop.state().fitted.turbo, 'turbo-conversion');
  assert.strictEqual(t.RC.workshop.state().fitted.intercooler, 'intercooler-sports');
  assert.strictEqual(t.RC.workshop.state().fitted.stage, 'turbo-stage-1');
  assert.strictEqual(t.RC.workshop.state().proposed.turbo, 'turbo-conversion');
  assert.strictEqual(t.RC.workshop.state().proposed.stage, 'turbo-stage-1');
});

test('a part keeps one view while its versions are compared, through a window in the nose', () => {
  const context = modelGame(), { RC } = context;
  for (const file of ['js/models/cutaway.js', 'js/workshop-focus.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
  }
  const { model, pivot } = car(THREE);
  const skin = model.children.length;
  const renderer = { localClippingEnabled: false };
  RC.core = { renderer };
  RC.car = { panels: () => ({ hood: { pivot } }) };
  const lid = pivot.children[0], paint = lid.material;
  const conversion = { turbo: 'turbo-conversion' };
  RC.workshopHood.update(2, model, true, conversion, 'intercooler');
  const empty = RC.workshopHood.selection('intercooler');
  assert.ok(renderer.localClippingEnabled && lid.material !== paint, 'the skin is cut');
  assert.ok(model.getObjectByName('engine-bay').getObjectByProperty('isMesh', true).material.clippingPlanes === null,
    'the parts themselves are whole');
  RC.workshopHood.update(2, model, true, { ...conversion, intercooler: 'intercooler-race' }, 'intercooler');
  assert.deepStrictEqual(RC.workshopHood.selection('intercooler'), empty);
  assert.strictEqual(RC.workshopFocus.part([[0, 0, 0], [1, 1, 1]], [1, 0, 0]).inside, true, 'seen from ahead');
  assert.strictEqual(RC.workshopFocus.part([[0, 0, 0], [1, 1, 1]], [0, 0, 1]).inside, false, 'seen from above');
  RC.workshopHood.update(2, model, true, conversion, 'ecu');
  assert.ok(!renderer.localClippingEnabled && lid.material === paint, 'and mended on switching');
  RC.workshopHood.update(2, model, true, conversion, 'intercooler');
  RC.workshopHood.close();
  assert.ok(!renderer.localClippingEnabled && lid.material === paint, 'and on leaving');
  assert.strictEqual(model.children.length, skin);
});
