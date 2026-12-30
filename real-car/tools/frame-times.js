/* Frame-work harness for perf bisects, v3 (work-based, low noise).
 * Run with:
 *   look real-car/scratch-t404.html /tmp/out.png --size 1280x720 \
 *        --do "wait 3000" --js real-car/tools/frame-times.js
 * The page must force weak mode BEFORE the game scripts run (scratch copy
 * of index.html with <script>location.hash='quality=low';</script> after
 * <body>; qualityOverride reads location.search + location.hash).
 * Measures WORK, not wall-clock frame time (software rendering quantizes
 * rAF to vsync multiples and drifts with machine load): renderer.render and
 * every module update are wrapped with performance.now() accumulators.
 * Scene, every run: start round, dismiss intro + first-play controls, car
 * stationary at the start pose, default chase camera.
 * Phase LIVE: 4 s warmup, then 8 s with everything running.
 * Phase FROZEN: dynamic modules no-op'd, traffic + pedestrians reset and
 * stepped 200 x 1/20 s (deterministic seed -> identical world state), then
 * 8 s. Reports avg render ms/frame and avg update ms/frame per phase plus
 * rAF-based fps for reference. JSON on window.__result and as the value. */
(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const out = { steps: [] };
  const log = (k, v) => out.steps.push(k + '=' + JSON.stringify(v));
  const acc = { render: 0, renderN: 0, update: 0 };
  const wrap = () => {
    const r = RC.core.renderer;
    if (!r.__wrapped) {
      const orig = r.render.bind(r);
      r.render = function (scene, camera) {
        const t0 = performance.now();
        orig(scene, camera);
        acc.render += performance.now() - t0; acc.renderN++;
      };
      r.__wrapped = true;
    }
    ['dealership', 'car', 'camera', 'player', 'traffic', 'pedestrians', 'emergency',
      'fire', 'police', 'garage', 'weapons', 'missions', 'hud', 'intro'].forEach((name) => {
      const m = RC[name];
      if (m && typeof m.update === 'function' && !m.__wrapped) {
        const orig = m.update.bind(m);
        m.update = function () {
          const t0 = performance.now();
          const res = orig.apply(null, arguments);
          acc.update += performance.now() - t0;
          return res;
        };
        m.__wrapped = true;
      }
    });
  };
  const reset = () => { acc.render = 0; acc.renderN = 0; acc.update = 0; };
  const measure = (ms) => new Promise((resolve) => {
    const deltas = [];
    let last = performance.now();
    const t0 = last;
    const tick = (now) => {
      deltas.push(now - last); last = now;
      if (now - t0 < ms) requestAnimationFrame(tick); else resolve(deltas);
    };
    requestAnimationFrame(tick);
  });
  const stats = (deltas) => {
    const d = deltas.slice(2).sort((a, b) => a - b);
    const sum = d.reduce((a, b) => a + b, 0);
    const frames = d.length;
    const info = RC.core.renderer.info.render;
    return { frames: frames,
      renderMs: +(acc.render / Math.max(1, acc.renderN)).toFixed(2),
      updateMs: +(acc.update / frames).toFixed(2),
      rafAvgMs: +(sum / frames).toFixed(1),
      fps: +(1000 / (sum / frames)).toFixed(1),
      calls: info.calls, tris: info.triangles };
  };
  try {
    wrap();
    RC.app.startRound();
    await sleep(1200);
    const click = (sel) => { const el = document.querySelector(sel); if (el) el.click(); };
    const key = (code, down) => window.dispatchEvent(
      new KeyboardEvent(down ? 'keydown' : 'keyup', { code: code, bubbles: true }));
    click('#intro-skip'); click('#btn-controls-back');
    key('Enter', true); key('Enter', false);
    await sleep(500); key('Enter', true); key('Enter', false);
    await sleep(500); key('Enter', true); key('Enter', false);
    await sleep(700); click('#btn-controls-back');
    const r = RC.core.renderer;
    log('weak', { shadows: r.shadowMap.enabled, pr: r.getPixelRatio(), hash: location.hash });
    log('scene', { mode: RC.app.getState(), speed: +(RC.car.state.speed || 0).toFixed(2),
      traffic: RC.traffic.vehicles.length });
    await sleep(4000);
    reset();
    log('live', stats(await measure(8000)));
    const saved = {};
    ['traffic', 'pedestrians', 'emergency', 'fire', 'police', 'weapons', 'missions']
      .forEach((name) => {
        const m = RC[name];
        if (m && typeof m.update === 'function') { saved[name] = m.update; m.update = function () {}; }
      });
    if (RC.traffic.reset) RC.traffic.reset();
    if (RC.pedestrians && RC.pedestrians.reset) RC.pedestrians.reset();
    for (let i = 0; i < 200; i++) {
      if (saved.traffic) saved.traffic(1 / 20);
      if (saved.pedestrians) saved.pedestrians(1 / 20);
    }
    await sleep(500);
    reset();
    log('frozen', stats(await measure(8000)));
    log('frozenScene', { traffic: RC.traffic.vehicles.length });
  } catch (e) { log('err', String(e)); }
  window.__result = out;
  return JSON.stringify(out);
})()
