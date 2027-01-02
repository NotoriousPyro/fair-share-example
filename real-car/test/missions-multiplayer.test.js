/* node --test — solo missions and jobs stay out of a shared game. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load(lanRole, introSeen = true) {
  const context = {
    window: null,
    document: { createElement: () => ({ style: {}, appendChild() {}, addEventListener() {} }),
      getElementById: () => null, addEventListener() {} },
    addEventListener() {},
    RC: {
      lan: { role: lanRole, id: lanRole ? 2 : 0, peers: [], dedicated: !!lanRole,
        on() {}, send() {} },
      app: { getState: () => 'play' },
      save: { load: () => ({ introSeen: introSeen }), markQuestCompleted() {} },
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
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/mission-rules.js'), 'utf8'), context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/interact-prompt.js'), 'utf8'), context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/missions.js'), 'utf8'), context);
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

test('free roam: an offer waiting points nowhere, and no giver is nearest', () => {
  const ctx = load(null);   /* intro seen: free roam */
  const m = ctx.RC.missions;
  /* an unaccepted offer waits at a pickup: it must not point anywhere */
  ctx.RC.jobs.pickup = () => ({ x: 6, z: 6, name: 'Fare' });
  assert.strictEqual(m.getMarker(), null, 'no minimap dot and no nearest-giver fallback');
  assert.strictEqual(m.isActive(), false, 'no HUD arrow');
  assert.strictEqual(m.objectiveTarget(), null, 'no automatic satnav route');
});

test('an accepted job is guided: dot, arrow and route follow its target', () => {
  const ctx = load(null);
  const m = ctx.RC.missions;
  ctx.RC.jobs.target = () => ({ x: 5, z: 5, name: 'Patient' });
  const marker = m.getMarker();
  assert.ok(marker && marker.x === 5 && marker.z === 5, 'the dot follows the accepted job');
  assert.strictEqual(m.isActive(), true, 'the HUD arrow shows');
  const target = m.objectiveTarget();
  assert.ok(target && target.x === 5 && target.z === 5, 'the satnav route follows it');
});

test('the intro story still guides to the hospital', () => {
  const ctx = load(null, false);   /* intro not seen yet */
  const m = ctx.RC.missions;
  const marker = m.getMarker();
  assert.ok(marker && marker.x === 0 && marker.z === 0, 'the dot points at the hospital');
  assert.strictEqual(m.isActive(), true, 'the HUD arrow shows');
  const target = m.objectiveTarget();
  assert.ok(target && target.key === 'hospital' && target.name === 'Hospital',
    'the satnav route leads to the hospital');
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
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/interact-prompt.js'), 'utf8'), ctx);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/jobs.js'), 'utf8'), ctx);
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
  let counterHere = false, jobPrompt = null;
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
      core: { input: { keys: {} } },
      legacyShopRooms: { atCounter: () => counterHere },
      jobs: { prompt: () => jobPrompt, target: () => null, pickup: () => null, objective: () => '' },
      world: { graph: { edges: [], nodes: new Proxy({}, { get: (o, id) => ({ x: String(id).length * 40, z: 5 }) }) } }
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ['vendor/three.min.js', 'data/pois.js', 'data/missions.js', 'mission-rules.js', 'interact-prompt.js', 'missions.js']) {
    loadScript.run(fs.readFileSync(path.join(__dirname, '../js', f), 'utf8'), ctx);
  }
  const THREE = ctx.THREE;
  ctx.RC.models = { vehicles: { ambulance: () => {
    const m = new THREE.Group();
    m.userData.size = { z: 5 };
    return m;
  } } };
  const m = ctx.RC.missions;
  m.init({ add: (o) => added.push(o), remove() {} });
  const pressE = () => {
    ctx.RC.core.input.keys.KeyE = true;
    m.update(0.1, car);
    ctx.RC.core.input.keys.KeyE = false;
    m.update(0.1, car);   /* the release, so the next press is a new edge */
  };
  Object.assign(car.pos, ctx.RC.data.pois.hospital);
  m.startRound();
  m.update(0.1, car);
  assert.strictEqual(m.busy(), false, 'stopping at a giver opens no card');
  const offer = m.prompt();
  assert.ok(offer && offer.button === 'Offer', 'the waiting offer feeds the HUD button');
  assert.strictEqual(byId['giver-line'].textContent, 'Press E: hear the job offer',
    'the desktop line says to press E');
  assert.notStrictEqual(byId['giver-line'].style.display, 'none', 'the line shows');
  counterHere = true;
  pressE();
  assert.strictEqual(m.busy(), false, 'the ammo counter owns the key: one press, one thing');
  assert.strictEqual(m.prompt(), null, 'no offer prompt while another control owns the key');
  assert.strictEqual(byId['giver-line'].style.display, 'none', 'the line hides with it');
  counterHere = false;
  jobPrompt = { text: 'take the fare', button: 'Fare' };
  pressE();
  assert.strictEqual(m.busy(), false, 'a job prompt owns the key too');
  jobPrompt = null;
  pressE();
  assert.strictEqual(m.busy(), true, 'the interact key opens the card');
  assert.strictEqual(m.prompt(), null, 'browsing the card shows no offer prompt');
  assert.strictEqual(byId['giver-line'].style.display, 'none', 'the line hides behind the card');
  ctx.RC.lan.role = 'guest';
  m.update(0.1, car);
  assert.strictEqual(m.busy(), false, 'the offer is closed in the shared game');
  ctx.RC.lan.role = null;
  car.pos.x += 100;
  m.update(0.1, car);
  Object.assign(car.pos, ctx.RC.data.pois.hospital);
  m.update(0.1, car);
  assert.strictEqual(m.busy(), false, 'driving back opens nothing by itself');
  pressE();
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

test('a dedicated city holds the job: the browser says what happens and is paid by it', () => {
  const claims = [], paid = [];
  let said = null, restorable = false;
  const ctx = {
    window: null, addEventListener() {},
    document: { body: { classList: { contains: () => false }, appendChild() {} },
      createElement: () => ({ style: {}, setAttribute() {} }) },
    RC: {
      lan: { role: 'guest', dedicated: true }, app: { getState: () => 'play' }, arrest: { active: false },
      lanMissions: { shared: () => true, state: () => ({ quest: null, job: said }),
        claim: word => claims.push(Array.from(word)) },
      missionRules: { AWAY: 90, WAITS: 25 }, save: { addWallet: n => paid.push(n) },
      core: { input: { keys: {} }, scene: { add() {} } },
      missions: { busy: () => false, active: () => false,
        makeMarker: () => ({ position: { set() {} } }) },
      player: { down: false, state: { mode: 'foot', pos: { x: 0, z: 0 } }, touch: () => false },
      car: { state: { pos: { x: 0, z: 0 } } }, police: { state: { wanted: 0 } },
      data: { pois: { shop: { x: 100, z: 100 } } }
    }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/interact-prompt.js'), 'utf8'), ctx);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/jobs.js'), 'utf8'), ctx);
  const jobs = ctx.RC.jobs;
  const errand = { working: false, level: 0, comfort: 1 };
  const kind = { name: 'ambulance', update() {}, prompt: () => null, errand: () => errand,
    end() { jobs.finish(kind); }, paid: sum => paid.push('thanks ' + sum),
    restore() {
      if (restorable) jobs.start(kind, { objective: () => 'To the hospital', target: () => null });
      return restorable;
    } };
  jobs.add(kind);

  said = { kind: 'ambulance', phase: 0, comfort: 1, left: 61 };
  jobs.update(0.1);
  assert.strictEqual(jobs.objective(), 'Get back into an ambulance for your call \u00b7 61 s left');
  restorable = true;
  jobs.update(0.1);
  assert.strictEqual(jobs.objective(), 'To the hospital \u00b7 61 s left');
  said.left = 90;
  assert.strictEqual(jobs.objective(), 'To the hospital', 'no countdown at the wheel');

  errand.working = true;
  jobs.update(0.1);
  assert.deepStrictEqual(claims.splice(0), [['work']]);
  said.working = true;
  errand.working = false;
  errand.level = 1;
  jobs.update(0.1);
  assert.deepStrictEqual(claims.splice(0), [['done', 1]]);
  jobs.paid('ambulance', 70);
  assert.deepStrictEqual(paid, [70, 'thanks 70']);

  said = null;                 /* the city no longer has it */
  jobs.update(4);
  assert.strictEqual(jobs.active, null);
});
