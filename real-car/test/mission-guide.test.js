// The mission keeps a route of its own beside any route of his, under one
// stable id across its steps; switching tracking off clears route, compass
// and marker at once and stays off through that mission's own steps.
require('./helpers/script-limit.js');
const assert = require('assert');
global.window = global;
let goal = null;
let give = null;                  /* what trackTarget answers: { id, target } */
function channel() {
  const state = { status: 'idle', target: null, version: 0 };
  return {
    state,
    start(t) { state.target = { x: t.x, z: t.z, mission: t.mission || null }; state.status = 'driving'; state.version++; },
    stop() { state.target = null; state.status = 'idle'; state.version++; }
  };
}
window.RC = {
  missions: {
    objectiveTarget: () => goal,
    trackTarget: (id) => give && give.id === id ? give.target : null,
    refresh() {}
  },
  player: { state: { pos: { x: 0, z: 0 } } },
  satnav: Object.assign(channel(), { mission: channel() })
};
require('../js/mission-guide.js');
const guide = RC.missionGuide, own = RC.satnav, mission = RC.satnav.mission;
const to = () => mission.state.target && mission.state.target.mission;
let now = 0;
performance.now = () => now;

goal = { key: 'hospital', mission: 'hospitalDrive', x: 10, z: 20, name: 'Hospital' };
guide.update();
assert.strictEqual(to(), 'hospitalDrive');
assert.strictEqual(guide.tracked(), 'hospitalDrive');
assert.strictEqual(guide.guided(), mission);

own.start({ x: 99, z: 99 });                 // a pin of his own
guide.update();
assert.strictEqual(to(), 'hospitalDrive', 'the mission keeps its route');
assert.strictEqual(guide.guided(), own, 'his route has the instructions');
goal = { key: 'clinic', mission: 'hospitalDrive', x: 50, z: 60, name: 'Clinic' };
guide.update();
assert.strictEqual(to(), 'hospitalDrive', 'one id across the steps');
assert.strictEqual(mission.state.target.x, 50, 'retargeted at the next step');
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
assert.strictEqual(to(), 'hospitalDrive');

guide.stop();                                // the cross on the mission's
guide.update();
assert.strictEqual(to(), 'hospitalDrive', 'its line stays');
assert.notStrictEqual(guide.guided(), mission);
assert(guide.canResume());
guide.resume();
assert.strictEqual(guide.guided(), mission);

/* switching tracking off */
own.start({ x: 99, z: 99 });
guide.untrack();
assert.strictEqual(mission.state.target, null, 'the mission route clears at once');
assert.strictEqual(guide.off(), true);
assert.strictEqual(guide.tracked(), null);
assert.strictEqual(guide.guided(), own, 'his own route is untouched');
assert.strictEqual(own.state.target.x, 99);

goal = { key: 'station', mission: 'hospitalDrive', x: 70, z: 80, name: 'Station' };
guide.update();
assert.strictEqual(mission.state.target, null, 'off through the mission\'s own step changes');
assert.strictEqual(guide.off(), true);

goal = { key: 'shop', mission: 'parcelRun', x: 5, z: 5, name: 'Shop' };
guide.update();
assert.strictEqual(to(), 'parcelRun', 'a different mission starting tracks itself');
assert.strictEqual(guide.off(), false);

/* off again, and a replay of the same mission starts it tracking */
guide.untrack();
goal = null;
guide.update();
guide.follow();                              // missions.begin: a new mission starts
goal = { key: 'shop', mission: 'parcelRun', x: 5, z: 5, name: 'Shop' };
guide.update();
assert.strictEqual(to(), 'parcelRun', 'starting the same mission again tracks it');

/* tracking an available mission leads to its giver, starting nothing */
goal = null;
guide.update();
give = { id: 'parcelRun', target: { key: 'shop', mission: 'parcelRun', giver: true,
  x: 5, z: 5, name: 'Shop' } };
assert.strictEqual(guide.track('parcelRun'), true);
assert.strictEqual(to(), 'parcelRun');
assert.strictEqual(guide.tracked(), 'parcelRun');
guide.update();
assert.strictEqual(to(), 'parcelRun', 'the route to the giver waits while nothing runs');
assert.strictEqual(goal, null, 'tracking starts nothing');

goal = { key: 'station', mission: 'parcelRun', x: 70, z: 80, name: 'Station' };
guide.update();
assert.strictEqual(mission.state.target.x, 70, 'when it starts, the route follows its steps');
give = null;

/* resume at the current step after switching off */
guide.untrack();
assert.strictEqual(guide.off(), true);
guide.resume();
assert.strictEqual(guide.off(), false);
assert.strictEqual(to(), 'parcelRun');
assert.strictEqual(mission.state.target.x, 70, 'resumed at the current step');

/* done, failed or cancelled: the route stops, his own never does */
own.start({ x: 99, z: 99 });
goal = null;
guide.update();
assert.strictEqual(mission.state.target, null);
assert.strictEqual(own.state.target.x, 99, 'his route is never taken away');

/* tracking what cannot be led to changes nothing */
assert.strictEqual(guide.track('nope'), false);
assert.strictEqual(mission.state.target, null);

guide.reset();                               // Restart
assert.strictEqual(mission.state.target, null);
assert.strictEqual(guide.off(), false);
goal = { key: 'hospital', mission: 'hospitalDrive', x: 10, z: 20, name: 'Hospital' };
guide.update();
assert.strictEqual(to(), 'hospitalDrive', 'a new round is guided again');
console.log('mission guide ok');

/* switched off stays off after Continue: a new round reads it from the save */
const stored = { trackingOff: null };
RC.save = { load: () => stored, save() {} };
give = null;
goal = { key: 'hospital', mission: 'hospitalDrive', x: 10, z: 20, name: 'Hospital' };
guide.follow();
guide.update();
guide.untrack();
guide.reset();
guide.update();
assert.strictEqual(to(), null, 'still off in the next round');
assert(guide.off());
guide.follow();                              // a mission starts, or a job is taken
guide.reset();
guide.update();
assert.strictEqual(to(), 'hospitalDrive', 'and on again is kept too');

/* taking a job tracks it, also the same kind he switched off before */
window.RC.interactPrompt = { line: () => () => {}, watch: () => () => false };
require('../js/jobs.js');
guide.untrack();
RC.jobs.start({}, {});
assert(!guide.off(), 'the next job is tracked');
