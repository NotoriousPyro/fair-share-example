/* look real-car/index.html --size 1280x720 --js real-car/tools/spawn-overlap.js
 * Default to the chase camera. Set onFoot to true to leave the car and
 * walk 80 m, or staleCamera to true for the distant-camera case, on a
 * separate fresh page. Reload after use. */
(() => {
  const staleCamera = false, onFoot = false;
  const traffic = RC.traffic, car = RC.car, player = RC.player, dt = 1 / 60;
  const lines = [onFoot ? 'Camera: on foot' : staleCamera ? 'Camera: distant' : 'Camera: chase'], idle = { throttle: 0, brake: 0, steer: 0 };
  let tested = 0;
  for (let run = 1; run <= 32; run++) {
    // Vacate nearby spots for the normal traffic replenishment pass.
    const node = RC.data.graph.nodes[run % 2 ? 'H2' : 'H4'];
    const x = node.x - 1.75, z = node.z - 2;
    const distance = v => Math.hypot(v.x - x, v.z - z);
    // Start at the opposite interchange before staging the car.
    RC.camera.camera.position.set(400, 3, -node.z);
    RC.camera.camera.lookAt(450, 0, -node.z);
    traffic.reset();
    const fleet = traffic.vehicles;
    const nearest = fleet.slice().sort((a, b) => distance(a) - distance(b));
    for (const v of nearest.slice(0, Math.max(2, fleet.length - 14))) v.dead = true;
    car.reset(new THREE.Vector3(x, 0, z), Math.PI);
    let walked = 0, cameraDistance = 0;
    if (onFoot) {
      player.init();
      if (!player.exit()) throw Error('Exit failed');
      const walkTarget = 80;
      const footDistance = () => Math.hypot(player.state.pos.x - x, player.state.pos.z - z);
      let steps = 0;
      RC.core.input.keys.KeyW = true;
      try {
        while (footDistance() < walkTarget && steps++ < 1000) player.update(0.05);
      } finally {
        RC.core.input.keys.KeyW = false;
      }
      walked = footDistance();
      cameraDistance = Math.hypot(RC.camera.camera.position.x - x,
        RC.camera.camera.position.z - z);
      if (walked < 60 || player.state.mode !== 'foot') throw Error('Walk staging failed');
    } else {
      // In play the camera catches up before the traffic refill step.
      if (!staleCamera) RC.camera.snap(car.state);
    }
    const pos = car.state.pos;
    car.update(dt, idle);
    if (Math.hypot(pos.x - x, pos.z - z) > 0.001) throw Error('Staging collision');

    const before = new Set(fleet.filter(v => !v.dead));
    traffic.update(dt);
    const born = fleet.filter(v => !before.has(v));
    // An oncoming car in the next lane can be only 3.5 m away.
    const ahead = born.filter(v => v.z >= z && Math.abs(v.x - x) < 2);
    const closest = Math.min(...ahead.map(distance));
    car.update(dt, idle);
    const push = Math.hypot(pos.x - x, pos.z - z);
    if (born.length) tested++;
    const result = !born.length ? 'SKIP' : closest < 4.2 || push > 0.01 ? 'FAIL' : 'PASS';
    lines.push(run + ' ' + result + ' ' + before.size + '->' + fleet.length +
      ' nearest=' + (born.length ? Math.min(...born.map(distance)).toFixed(2) + 'm' : 'none') +
      ' ahead=' + (ahead.length ? closest.toFixed(2) + 'm' : 'none') +
      ' push=' + push.toFixed(2) + 'm' +
      (onFoot ? ' walk=' + walked.toFixed(2) + 'm' +
        ' camera=' + cameraDistance.toFixed(2) + 'm' : ''));
  }
  if (!tested) throw Error('No vehicles spawned');
  return lines.join('\n');
})()
