/* node --test — tracking a mission in js/missions.js: one stable id per
 * mission on the satnav target, where the list's Track leads, and
 * switching tracking off clears marker, dot, arrow and line while the
 * mission itself runs on. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

function load(options) {
  const o = options || {};
  let off = false, followed = 0;
  const quest = {
    id: 'run', title: 'The run', giver: 'shop', giverName: 'Kim', destination: 'station',
    objectiveText: 'Take the parcel at the shop', afterPickupText: 'Deliver it to the station',
    successText: 'Delivered',
    triggers: {
      pickup: { poi: 'shop', type: 'drive', belowKmh: 5 },
      success: { poi: 'station', type: 'drive', belowKmh: 5 }
    }
  };
  function el() {
    return { style: {}, classList: { add() {}, toggle() {} }, setAttribute() {},
      appendChild() {}, addEventListener() {}, textContent: '', className: '', id: '' };
  }
  const context = {
    window: null,
    document: { createElement: el, getElementById: () => null,
      body: { appendChild() {} }, addEventListener() {} },
    addEventListener() {},
    THREE: {
      DoubleSide: 2,
      Group: function () {
        this.children = [];
        this.position = { set() {} };
        this.add = function (m) { this.children.push(m); };
      },
      Mesh: function (geometry, material) {
        this.material = material;
        this.position = { set() {}, x: 0, y: 0, z: 0 };
        this.rotation = { x: 0, y: 0 };
      },
      RingGeometry: function () {},
      CylinderGeometry: function () {},
      MeshBasicMaterial: function () { this.color = { setHex() {} }; }
    },
    RC: {
      lan: { role: null },
      lanMissions: o.held ? { shared: () => true, state: () => ({ quest: ['run', false] }),
        claim() {} } : undefined,
      app: { getState: () => 'play', setState() {}, showPassed() {} },
      save: { load: () => ({ introSeen: o.introSeen !== false }),
        markQuestCompleted() {}, markIntroSeen() {} },
      data: { missions: { intro: { cards: [{}, {}, {}, { text: 'Drive Dad to the hospital' }, {}] },
          quests: [quest] },
        pois: {
          hospital: { x: 0, z: 0, radius: 10 },
          shop: { x: 100, z: 100, radius: 10 },
          station: { x: 200, z: 200, radius: 10 },
          clinic: { x: 300, z: 300, radius: 10 }
        } },
      player: { state: { mode: 'driving', pos: { x: 500, z: 500 } } },
      car: { state: { pos: { x: 500, z: 500 }, speed: 0 } },
      jobs: { objective: () => '', target: () => null, pickup: () => null,
        prompt: () => null, active: null },
      hud: { setTarget() {}, clearTarget() {} },
      world: { graph: { nodes: {}, edges: [] } },
      missionGuide: { off: () => off, follow: () => { followed++; } }
    }
  };
  context.window = context;
  vm.createContext(context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/mission-rules.js'), 'utf8'), context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/interact-prompt.js'), 'utf8'), context);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/missions.js'), 'utf8'), context);
  return { ctx: context, m: context.RC.missions,
    setOff(v) { off = v; }, followed: () => followed };
}

test('the story objective carries one stable mission id', () => {
  const s = load({ introSeen: false });
  const t = s.m.objectiveTarget();
  assert.strictEqual(t.mission, 'hospitalDrive');
  assert.strictEqual(t.key, 'hospital');
  assert.strictEqual(s.m.getObjective(), 'Drive Dad to the hospital');
  const track = s.m.trackTarget('hospitalDrive');
  assert.strictEqual(track.mission, 'hospitalDrive');
  assert.strictEqual(track.key, 'hospital');
});

test('switching tracking off clears line, dot and arrow; the mission runs on', () => {
  const s = load({ introSeen: false });
  s.setOff(true);
  assert.strictEqual(s.m.getObjective(), '', 'the HUD line clears');
  assert.strictEqual(s.m.objectiveLine(), 'Drive Dad to the hospital', 'the list still reads it');
  assert.strictEqual(s.m.getMarker(), null, 'no minimap dot');
  assert.strictEqual(s.m.isActive(), false, 'no HUD arrow');
  assert.strictEqual(s.m.objectiveTarget().mission, 'hospitalDrive', 'the story runs on');
});

test('tracking an available mission leads to its giver and starts nothing', () => {
  const s = load({ introSeen: true });
  assert.strictEqual(s.m.objectiveTarget(), null, 'nothing runs');
  const t = s.m.trackTarget('run');
  assert.strictEqual(t.mission, 'run');
  assert.strictEqual(t.key, 'shop', 'to its giver');
  assert.strictEqual(t.giver, true);
  assert.strictEqual(s.m.objectiveTarget(), null, 'tracking starts nothing');
  assert.strictEqual(s.m.trackTarget('hospitalDrive'), null, 'the story is told');
  assert.strictEqual(s.m.trackTarget('nope'), null, 'unknown id');
});

test('a running mission is tracked at its current step, one at a time', () => {
  const s = load({ introSeen: true, held: true });
  s.m.init({ add() {} });                    /* a scene, so update() runs */
  s.m.update(0.016, { pos: { x: 500, z: 500 }, speed: 0 });
  assert.strictEqual(s.followed(), 1, 'starting a mission tells the guide to track it');
  const t = s.m.objectiveTarget();
  assert.strictEqual(t.mission, 'run');
  assert.strictEqual(t.key, 'shop', 'the current step');
  const track = s.m.trackTarget('run');
  assert.strictEqual(track.key, 'shop', 'tracking it resumes at its step');
  assert.strictEqual(track.giver, undefined, 'not a route to a giver');
  assert.strictEqual(s.m.trackTarget('hospitalDrive'), null, 'one mission at a time');
  s.setOff(true);
  assert.strictEqual(s.m.getMarker(), null, 'off clears the quest marker too');
  assert.strictEqual(s.m.getObjective(), '', 'and its line');
  assert.strictEqual(s.m.objectiveTarget().mission, 'run', 'the quest runs on');
});

test('an accepted job carries the id the map list names', () => {
  const s = load({ introSeen: true });
  s.ctx.RC.ambulanceJobs = {};
  s.ctx.RC.jobs.active = s.ctx.RC.ambulanceJobs;
  s.ctx.RC.jobs.target = () => ({ x: 40, z: 40, name: 'Patient' });
  assert.strictEqual(s.m.objectiveTarget().mission, 'ambulanceCalls');
  assert.strictEqual(s.m.trackTarget('ambulanceCalls').mission, 'ambulanceCalls',
    'tracking the running call resumes at its target');
  s.ctx.RC.taxi = {};
  s.ctx.RC.jobs.active = s.ctx.RC.taxi;
  assert.strictEqual(s.m.objectiveTarget().mission, 'taxiFare');
});
