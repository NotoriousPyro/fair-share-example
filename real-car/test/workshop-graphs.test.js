/* node --test real-car/test/*.test.js — the workshop's comparison shows what a
 * part gains and loses, and only what its system can change. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

const context = {};
context.window = context;
vm.createContext(context);
['data/tuning.js', 'data/physicsTuning.js', 'vehicle-handling.js', 'data/transmissions.js', 'transmission.js', 'tuning-parts.js',
  'tuning-engine.js', 'tuning-chassis.js', 'workshop-graphs.js', 'tuning-menu.js'].forEach(f =>
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), context));
const RC = context.RC;
const base = { maxSpeed: RC.data.tuning.car.maxSpeed, knots: RC.data.tuning.car.accelCurve };
const car = parts => RC.tuningMenu.figures({ id: 'own' }, base, parts, {});

test('race cams lose pull low down and gain it high up, and both are said', () => {
  const r = RC.workshopGraphs.ranges(car({}), car({ cams: 'cams-race' }));
  assert.ok(r.loss.length && r.gain.length);
  assert.ok(r.loss[0][0] < r.gain[0][0]);
  const power = RC.workshopGraphs.rows('Engine', 'cams', car({}), car({ cams: 'cams-race' }))[0];
  assert.ok(power.unit === 'kW' && power.change === power.to - power.from && power.better === 1);
});

test('damaged wheels change what it does now; dents alone do not, and that is said', () => {
  const wear = { drive: 0.6, drag: 0, maxSpeed: 22, muFront: 0.5, muRear: 1 };
  RC.models = { wheelDamage: { resistance: () => 0 } };
  const sound = car({}), hurt = RC.tuningMenu.figures({ id: 'own' }, base, {}, {}, wear);
  assert.ok(hurt.top < sound.top && hurt.grip < sound.grip);
  assert.ok(hurt.sprint === null || hurt.sprint > sound.sprint);

  const node = () => ({ children: [], appendChild(n) { this.children.push(n); },
    getContext: () => new Proxy({}, { get: () => () => {} }), addEventListener() {},
    set textContent(t) { this.text = t; }, get textContent() { return this.text || ''; } });
  context.document = { createElement: node };
  const said = n => n.textContent + ' ' + n.children.map(said).join(' ');
  const host = node();
  RC.workshopGraphs.compare(host, { system: 'Engine', slot: 'cams', current: sound, selected: sound,
    condition: 50, wear: null });
  assert.match(said(host), /50%: dents and scratches do not slow the car/);
  assert.doesNotMatch(said(host), /Wheel damage|repaired/);
});

test('tyres are compared by grip, not by engine figures; less roll is better', () => {
  const rows = (slot, part) => RC.workshopGraphs.rows('Chassis', slot, car({}), car({ [slot]: part }));
  const tyres = rows('tyres', 'tyres-race');
  assert.deepStrictEqual(Array.from(tyres, r => r.name), ['Road grip', 'Grass grip', 'Turn-in']);
  assert.deepStrictEqual([tyres[0].better, tyres[1].better], [1, -1]);
  const roll = rows('suspension', 'suspension-sports').find(r => r.name === 'Body roll');
  assert.ok(roll.change < 0 && roll.better === 1);
});

test('a flat or lost wheel slows the figures as it slows the driven car', () => {
  context.THREE = context.THREE || {};
  loadScript.run(fs.readFileSync(path.join(__dirname, '..', 'js', 'models', 'wheel-damage.js'), 'utf8'), context);
  const damage = RC.models.wheelDamage;
  const loads = RC.data.physicsTuning.weightTransfer;
  const at = w => damage.resistance(w, 10, loads.staticFrontLoadN, loads.staticRearLoadN);
  /* as effects() gives them: drag and maxSpeed are an AI driver's */
  const wear = more => Object.assign({ drive: 1, muFront: 1, muRear: 1, lost: [], flatFront: 0,
    flatRear: 0, hubDrag: 0, drag: 0, maxSpeed: Infinity }, more);
  const flat = wear({ flatFront: 1, drag: 0.7, maxSpeed: 22 });
  const lost = wear({ lost: [0], hubDrag: 7, drag: 3, maxSpeed: 8 });
  const drive = w => RC.tuningMenu.figures({ id: 'own' }, base, {}, {}, w);
  const sound = drive(null);
  for (const w of [flat, lost]) {
    const got = drive(w);
    assert.deepStrictEqual(got, drive(Object.assign({}, w, { drag: 0, maxSpeed: Infinity })));
    assert.ok(got.top > 0 && got.top < sound.top, 'pulls away from rest, and is slower');
  }
  assert.ok(at(flat) < 0.5 && drive(flat).top > 22 * 3.6, 'no cap on a flat');
  assert.ok(drive(lost).top < drive(flat).top);
});

test('the panel follows the visit, and is empty once it is over', () => {
  const node = () => ({ children: [], appendChild(n) { this.children.push(n); },
    getContext: () => new Proxy({}, { get: () => () => {} }), addEventListener() {},
    set textContent(t) { this.text = t; this.children = []; }, get textContent() { return this.text || ''; } });
  context.document = { createElement: node };
  let tell;
  RC.workshop = { subscribe: fn => { tell = fn; } };
  const host = node();
  RC.workshopGraphs.mount(host);
  const visit = { open: true, car: { id: 'own' }, system: 'Chassis', slot: 'tyres', base,
    fitted: {}, proposed: { tyres: 'tyres-race' }, settings: {}, condition: 100, wear: null };
  tell(visit);
  assert.strictEqual(host.children.length, 1, 'the table of a chassis part');
  tell(Object.assign({}, visit, { system: 'Engine' }));
  assert.strictEqual(host.children.length, 0, 'a part of another system is not compared');
  tell(visit);
  tell(Object.assign({}, visit, { open: false }));
  assert.strictEqual(host.children.length, 0);
});
