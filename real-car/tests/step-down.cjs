/* Walking or running down onto lower ground: both shoes keep stepping. */
require('../test/helpers/script-limit.js');
const assert = require('node:assert/strict');
global.window = global;
global.THREE = require('../js/vendor/three.min.js');
require('../js/gait.js');
require('../js/models/bed-step.js');

function figure() {
  const root = new THREE.Group(), spine = new THREE.Bone();
  spine.position.y = 0.91;
  root.add(spine);
  const rig = { spine };
  for (const [s, x] of [['L', -0.1], ['R', 0.1]]) {
    const hip = new THREE.Bone(), knee = new THREE.Bone(), foot = new THREE.Bone();
    hip.position.set(x, 0.91, 0);
    knee.position.set(0, -0.42, 0);
    foot.position.set(0, -0.42, 0);
    foot.userData.sole = { height: 0.07, heel: 0.06, ball: -0.12 };
    root.add(hip); hip.add(knee); knee.add(foot);
    rig['leg' + s] = hip; rig['knee' + s] = knee; rig['foot' + s] = foot;
    rig['arm' + s] = new THREE.Bone(); rig['elbow' + s] = new THREE.Bone();
  }
  return { root, rig };
}

function goDown(drop, speed, angle, lead, fps) {
  const { root, rig } = figure();
  const walk = RC.gait.make(rig, root);
  rig.gait = walk;
  const step = RC.models.bedStep.make(rig, root);
  const ground = (x, z) => z > 0 ? drop : 0;
  const dt = 1 / fps, yaw = angle;
  let x = 0, z = 1 + lead, y = drop;
  const planted = [null, null], steps = [[], []];
  for (let t = 0; t < 6; t += dt) {
    x -= Math.sin(yaw) * speed * dt;
    z -= Math.cos(yaw) * speed * dt;
    y += (ground(x, z) - y) * Math.min(1, 14 * dt);
    root.position.set(x, y, z);
    root.rotation.y = yaw;
    walk.step(dt, x, y, z, yaw, ground);
    step.step(dt, x, y, z, yaw, ground);
    const feet = step.active ? step.feet : walk.feet;
    feet.forEach((f, i) => {
      const down = step.active ? f.load > 0 : f.down;
      if (down && !planted[i]) steps[i].push(t);
      planted[i] = down;
    });
  }
  const what = `drop ${drop} m at ${speed} m/s, angle ${angle}, lead ${lead}, ${fps} fps`;
  steps.forEach((s, i) => {
    const late = s.filter(t => t > 3).length;
    assert.ok(late >= 3, `foot ${i} came down ${late} times in the last 3 s: ${what}`);
  });
  assert.equal(step.active, false, `still posed for uneven ground on the flat: ${what}`);
}

for (const drop of [0.15, 0.3, 0.55]) {
  for (const speed of [1.6, 4.2]) {
    for (const angle of [0, 0.6, 1.1]) {
      for (const lead of [0, 0.17, 0.33, 0.5]) {
        for (const fps of [30, 60]) goDown(drop, speed, angle, lead, fps);
      }
    }
  }
}
console.log('Both legs keep stepping after walking down onto lower ground.');
