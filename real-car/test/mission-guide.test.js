// The satnav leads to the objective, and a route of his own goes first.
const assert = require('assert');
global.window = global;
let goal = null;
const state = { status: 'idle', target: null };
window.RC = {
  missions: { objectiveTarget: () => goal },
  player: { state: { pos: { x: 0, z: 0 } } },
  satnav: {
    state,
    start(t) { state.target = { x: t.x, z: t.z, mission: t.mission || null }; state.status = 'driving'; },
    stop() { state.target = null; state.status = 'idle'; }
  }
};
require('../js/mission-guide.js');
const guide = RC.missionGuide, to = () => state.target && state.target.mission;

goal = { key: 'hospital', x: 10, z: 20, name: 'Hospital' };
guide.update();
assert.strictEqual(to(), 'hospital');

RC.satnav.start({ x: 99, z: 99 });          // a pin of his own
guide.update();
assert.strictEqual(to(), null, 'his route goes first');
assert(guide.canResume());
goal = { key: 'clinic', x: 50, z: 60, name: 'Clinic' };
guide.update();
assert.strictEqual(state.target.x, 99, 'also when the objective moves on');
RC.satnav.stop();
guide.update();
assert.strictEqual(to(), 'clinic', 'back to the mission');

RC.satnav.stop();                           // the cross on the mission route
guide.update(); guide.update();
assert.strictEqual(state.target, null);
guide.resume();
assert.strictEqual(to(), 'clinic');

goal = null;                                // done, failed or cancelled
guide.update();
assert.strictEqual(state.target, null);
RC.satnav.start({ x: 99, z: 99 });
guide.update();
assert.strictEqual(state.target.x, 99, 'his route is never taken away');

goal = { key: 'hospital', x: 10, z: 20, name: 'Hospital' };
RC.satnav.stop();
guide.update(); guide.update();
guide.reset(); RC.satnav.stop();            // Restart: app.js clears both
guide.update();
assert.strictEqual(to(), 'hospital', 'a new round is guided again');
console.log('mission guide ok');
