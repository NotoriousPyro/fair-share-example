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