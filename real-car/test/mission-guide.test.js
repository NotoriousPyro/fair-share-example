// The mission keeps a route of its own beside any route of his, and the turn
// instructions are his while his route runs.
require('./helpers/script-limit.js');
const assert = require('assert');
global.window = global;
let goal = null;
function channel() {
  const state = { status: 'idle', target: null, version: 0 };
  return {
    state,
    start(t) { state.target = { x: t.x, z: t.z, mission: t.mission || null }; state.status = 'driving'; state.version++; },
    stop() { state.target = null; state.status = 'idle'; state.version++; }
  };
}
window.RC = {
  missions: { objectiveTarget: () => goal },
  player: { state: { pos: { x: 0, z: 0 } } },
  satnav: Object.assign(channel(), { mission: channel() })
};
require('../js/mission-guide.js');
const guide = RC.missionGuide, own = RC.satnav, mission = RC.satnav.mission;
const to = () => mission.state.target && mission.state.target.mission;
let now = 0;
performance.now = () => now;

goal = { key: 'hospital', x: 10, z: 20, name: 'Hospital' };
guide.update();
assert.strictEqual(to(), 'hospital');
assert.strictEqual(guide.guided(), mission);

own.start({ x: 99, z: 99 });                 // a pin of his own
guide.update();
assert.strictEqual(to(), 'hospital', 'the mission keeps its route');
assert.strictEqual(guide.guided(), own, 'his route has the instructions');
goal = { key: 'clinic', x: 50, z: 60, name: 'Clinic' };
guide.update();
assert.strictEqual(to(), 'clinic', 'the objective moves on');
assert.strictEqual(own.state.target.x, 99, 'and leaves his alone');

guide.resume();                              // the mission's turns, his line kept
assert.strictEqual(guide.guided(), mission);
assert.strictEqual(own.state.target.x, 99);
own.start({ x: 98, z: 98 });
assert.strictEqual(guide.guided(), own, 'a new pin speaks again');

own.state.status = 'arrived';
assert.strictEqual(guide.guided(), own, 'his arrival is told first');
now += 4000;
assert.strictEqual(guide.guided(), mission, 'then back to the mission');

own.start({ x: 99, z: 99 });
guide.stop();                                // the cross on his own route
assert.strictEqual(own.state.target, null);
assert.strictEqual(guide.guided(), mission);
assert.strictEqual(to(), 'clinic');

guide.stop();                                // the cross on the mission's
guide.update();
assert.strictEqual(to(), 'clinic', 'its line stays');
assert.notStrictEqual(guide.guided(), mission);
assert(guide.canResume());
guide.resume();
assert.strictEqual(guide.guided(), mission);

own.start({ x: 99, z: 99 });
goal = null;                                 // done, failed or cancelled
guide.update();
assert.strictEqual(mission.state.target, null);
assert.strictEqual(own.state.target.x, 99, 'his route is never taken away');

goal = { key: 'hospital', x: 10, z: 20, name: 'Hospital' };
guide.update();
guide.reset();                               // Restart
assert.strictEqual(mission.state.target, null);
guide.update();
assert.strictEqual(to(), 'hospital', 'a new round is guided again');
console.log('mission guide ok');
