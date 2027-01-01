/* node --test — solo missions and jobs stay out of a shared game. */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function load(lanRole) {
  const context = {
    window: null,
    document: { createElement: () => ({ style: {}, appendChild() {}, addEventListener() {} }),
      getElementById: () => null, addEventListener() {} },
    addEventListener() {},
    RC: {
      lan: { role: lanRole, id: lanRole ? 2 : 0, peers: [], dedicated: !!lanRole,
        on() {}, send() {} },
      app: { getState: () => 'play' },
      save: { load: () => ({ introSeen: true }), markQuestCompleted() {} },
      data: { missions: { intro: { cards: [] } }, pois: {
        hospital: { x: 0, z: 0, radius: 10 },
        shop: { x: 100, z: 100, radius: 10 },
        station: { x: 200, z: 200, radius: 10 }
      } },
      player: { state: { mode: 'driving', pos: { x: 0, z: 0 } } },
      jobs: { objective: () => 'Job text', target: () => null, pickup: () => null,
        busy: () => false, active: () => false },
      hud: { setTarget() {}, clearTarget() {} },
      world: { graph: { nodes: {}, edges: [] } }
    }
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/missions.js'), 'utf8'), context);
  return context;
}

test('solo: the objective shows in a solo game', () => {
  const ctx = load(null);
  const m = ctx.RC.missions;
  assert.notStrictEqual(m.getObjective(), '', 'solo shows an objective');
});

test('multiplayer: no solo mission text, no target, no markers', () => {
  const ctx = load('guest');
  const m = ctx.RC.missions;
  assert.strictEqual(m.getObjective(), '', 'no objective line in a shared game');
  assert.strictEqual(m.isActive(), false, 'no mission dot on the minimap');
  assert.strictEqual(m.getMarker(), null, 'no minimap marker');
  assert.strictEqual(m.objectiveTarget(), null, 'no satnav target');
});

test('leaving the shared game brings the solo text back', () => {
  const ctx = load('guest');
  const m = ctx.RC.missions;
  assert.strictEqual(m.getObjective(), '', 'silent while in the shared game');
  ctx.RC.lan.role = null;   /* he leaves */
  ctx.RC.lan.id = 0;
  assert.notStrictEqual(m.getObjective(), '', 'the solo objective returns on leaving');
});
test('joining takes a job line, its button and its marker off the screen', () => {
  const els = [];
  const marker = { visible: false, position: { set() {} } };
  const ctx = {
    window: null, addEventListener() {},
    document: { body: { classList: { contains: () => false }, appendChild: (e) => els.push(e) },
      createElement: () => ({ style: {}, setAttribute() {} }) },
    RC: {
      lan: { role: null }, app: { getState: () => 'play' }, arrest: { active: false },
      core: { input: { keys: {} }, scene: { add() {} } },
      missions: { busy: () => false, active: () => false, makeMarker: () => marker },
      player: { down: false, state: { mode: 'driving', pos: { x: 0, z: 0 } }, touch: () => false },
      car: { state: { pos: { x: 0, z: 0 } } }, police: { state: { wanted: 0 } },
      data: { pois: { shop: { x: 100, z: 100 } } }
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../js/jobs.js'), 'utf8'), ctx);
  const jobs = ctx.RC.jobs;
  const kind = { update() {}, end() {}, press() {}, prompt: () => ({ text: 'take the fare', button: 'Fare' }) };
  jobs.add(kind);
  jobs.start(kind, { objective: () => 'Fare', target: () => ({ x: 5, z: 5 }) });
  jobs.update(0.1);
  assert.strictEqual(els[0].style.display, '');
  assert.strictEqual(marker.visible, true);
  ctx.RC.lan.role = 'guest';
  jobs.update(0.1);
  assert.strictEqual(els[0].style.display, 'none');
  assert.strictEqual(jobs.prompt(), null, 'no phone button');
  assert.strictEqual(marker.visible, false);
  ctx.RC.lan.role = null;
  jobs.update(0.1);
  assert.strictEqual(els[0].style.display, '', 'the job is back after leaving');
  assert.strictEqual(marker.visible, true);
});

test('joining closes an open offer and parks the escort ambulance', () => {
  const byId = {}, added = [], solid = new Set();
  const el = () => {
    const e = { style: {}, on: {}, appendChild() {}, setAttribute() {},
      addEventListener(type, fn) { this.on[type] = fn; } };
    Object.defineProperty(e, 'id', { set(v) { byId[v] = e; } });
    return e;
  };
  const car = { pos: { x: 0, z: 0 }, speed: 0 };
  const ctx = {
    window: null, addEventListener() {}, console,
    document: { createElement: el, getElementById: () => null, addEventListener() {}, body: el() },
    RC: {
      lan: { role: null }, app: { getState: () => 'play' },
      save: { load: () => ({ introSeen: true, questsCompleted: [] }) },
      player: { state: { mode: 'driving', pos: car.pos } },
      car: { state: car, addDynamicStatic: (m) => solid.add(m), removeDynamicStatic: (m) => solid.delete(m) },
      world: { graph: { edges: [], nodes: new Proxy({}, { get: (o, id) => ({ x: String(id).length * 40, z: 5 }) }) } }
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ['vendor/three.min.js', 'data/pois.js', 'data/missions.js', 'missions.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../js', f), 'utf8'), ctx);
  }
  const THREE = ctx.THREE;
  ctx.RC.models = { vehicles: { ambulance: () => {
    const m = new THREE.Group();
    m.userData.size = { z: 5 };
    return m;
  } } };
  const m = ctx.RC.missions;
  m.init({ add: (o) => added.push(o), remove() {} });
  Object.assign(car.pos, ctx.RC.data.pois.hospital);
  m.startRound();
  m.update(0.1, car);
  assert.strictEqual(m.busy(), true, 'an offer card is open');
  ctx.RC.lan.role = 'guest';
  m.update(0.1, car);
  assert.strictEqual(m.busy(), false, 'the offer is closed in the shared game');
  ctx.RC.lan.role = null;
  car.pos.x += 100;
  m.update(0.1, car);
  Object.assign(car.pos, ctx.RC.data.pois.hospital);
  m.update(0.1, car);
  byId['quest-start'].on.click();
  const amb = added.find((o) => o.name === 'quest-ambulance');
  assert.ok(amb.visible && solid.has(amb), 'the escort is on the road');
  ctx.RC.lan.role = 'guest';
  m.update(0.1, car);
  assert.ok(!amb.visible && !solid.has(amb), 'unseen and not solid in the shared game');
  ctx.RC.lan.role = null;
  m.update(0.1, car);
  assert.ok(amb.visible && solid.has(amb), 'back after leaving');
});
