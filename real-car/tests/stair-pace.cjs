const assert = require('node:assert/strict');
global.window = global;
require('../js/models/bed-step.js');
const { stairSpeed, stairSwing } = RC.models.bedStep;
for (const run of [0.16, 0.22, 0.28, 0.35]) {
  const flight = { run };
  const walk = stairSpeed(flight, false);
  const fast = stairSpeed(flight, true);
  assert.equal(walk, Math.min(0.76, run / 0.34));
  assert.ok(fast > walk);
  assert.ok(fast * stairSwing(flight, fast) <= run);
  assert.ok(walk * stairSwing(flight, walk) <= run);
  assert.ok(stairSwing(flight, fast) < stairSwing(flight, walk));
  assert.equal(stairSwing(flight, 0), 0.30);
  assert.equal(stairSwing(flight, 6), stairSwing(flight, fast));
}
console.log('Stair walking keeps its old pace and sprint advances no more than one tread per swing.');
