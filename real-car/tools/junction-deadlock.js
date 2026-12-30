/* Run with look real-car/index.html --js real-car/tools/junction-deadlock.js on five fresh pages.
 * Each page covers 12 C23 and 2 N17 runs. Evaluate all 60 and 10 before calling a fix.
 * Advances traffic and signals only. Reload afterwards to resume normal play.
 * To replay, use the same viewport and set skip to the reported value. */
(() => {
  const hz = 20, seconds = 600, runs = 12;
  const traffic = RC.traffic, lights = RC.world.lightState;
  let tick = 0;

  // Mirror the traffic following gate at rest, allowing 10 cm of creep.
  function blocks(car, other) {
    const x = other.x - car.x, z = other.z - car.z;
    const d2 = x * x + z * z;
    return d2 > 0.0001 && d2 <= 5.1 * 5.1 &&
      x * car.fx + z * car.fz > 0 && Math.abs(z * car.fx - x * car.fz) < 2.5;
  }

  // Remove cars with a clear exit until only cycles and their queues remain.
  function boxed(cars) {
    let count;
    do {
      count = cars.length;
      cars = cars.filter(car => cars.some(other => blocks(car, other)));
    } while (cars.length !== count);
    return cars;
  }

  function observe(name, x, z) {
    // Keep the player off the approaches while retaining nearby traffic.
    RC.car.reset(new THREE.Vector3(x + 35, 0, z + 35), 0);
    traffic.reset();
    const since = new Map(), seen = new Set();
    let peak = 0, at = 0;
    for (tick = 1; tick <= seconds * hz; tick++) {
      traffic.update(1 / hz);
      const waiting = traffic.vehicles.filter(car => {
        if (Math.hypot(car.x - x, car.z - z) > 40) return false;
        seen.add(car);
        return Math.abs(car.speed) <= 0.1;
      });
      const trapped = boxed(waiting);
      for (const car of since.keys()) {
        if (!trapped.includes(car)) since.delete(car);
      }
      let count = 0;
      for (const car of trapped) {
        if (!since.has(car)) since.set(car, tick);
        if (tick - since.get(car) > 30 * hz) count++;
      }
      if (count > peak) {
        peak = count;
        at = tick / hz;
      }
    }
    if (!seen.size) throw new Error(name + ' had no traffic');
    return name + (peak ? ' FAIL' : ' PASS') + ' boxed=' + peak +
      ' seen=' + seen.size + (peak ? ' peak at ' + at + 's' : '');
  }

  try {
    RC.world.lightState = (id, dir) => lights(id, dir, tick * 1000 / hz);
    // Identical fresh pages otherwise replay the same seeded fleet.
    const skip = Math.floor(Math.random() * 64);
    for (let i = 0; i < skip; i++) traffic.reset();
    const lines = ['Traffic resets skipped: ' + skip];
    for (let run = 1; run <= runs; run++) {
      lines.push(run + ' ' + observe('C23', -300, -400));
      if (run <= 2) lines.push(run + ' ' + observe('N17', 300, 300));
    }
    return lines.join('\n');
  } finally {
    RC.world.lightState = lights;
  }
})()
