/* The town's life with no browser: traffic, passers-by, police and the other
 * services, run by the game's own files as a browser host runs them, in a
 * thread of their own so that walking never waits for them. The files draw
 * and play sounds as they go; here that goes nowhere. Where the game looks
 * for the host's own player it finds one of the players, and nobody can
 * accuse that one of anything, as the server is seat 1.
 * With nobody in the city nothing runs, and all of it keeps. */
'use strict';
const { Worker } = require('node:worker_threads');
const combat = require('./combat.js');

const STEP = 50;              /* ms between steps */
const SURVEY = 30;            /* m: a home this near a player is measured */
const MEASURE = 15;           /* ms of a step, at most, spent measuring homes */
/* the shell, and what only a person at a screen needs */
const NOT = /^js\/(loading|first-draw|app|intro|credits|lan\/qr)\.js$/;

/* The thread. It is started from this function's own text, as the packaged
 * program has only one script: so it names nothing from outside itself. */
function town(fighting) {
  const { parentPort, workerData } = require('node:worker_threads');
  const vm = require('node:vm');
  const { performance } = require('node:perf_hooks');
  const { files, step, survey, budget } = workerData;
  const every = setInterval, real = console;

  /* anything asked of it is there, does nothing and counts as nought */
  function nothing() {
    const kept = {};
    return new Proxy(function () {}, {
      get(t, key) {
        if (key === Symbol.toPrimitive) return () => 0;
        if (key === Symbol.iterator) return function* () {};
        if (key === 'then') return undefined;
        if (key === 'length') return key in kept ? kept[key] : 0;
        if (!(key in kept)) kept[key] = key === 'data' ? new Uint8ClampedArray(65536) : nothing();
        return kept[key];
      },
      set(t, key, value) { kept[key] = value; return true; },
      apply: () => nothing(),
      construct: () => nothing()
    });
  }

  /* this thread's globals are the page */
  const page = {
    window: globalThis, self: globalThis, document: nothing(), screen: nothing(),
    /* or the vendored scripts take this for Node and keep to themselves */
    module: undefined, exports: undefined, define: undefined,
    navigator: { userAgent: 'server', maxTouchPoints: 0 },
    location: { search: '', href: '', hash: '', protocol: 'file:' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    fetch: () => new Promise(() => {}), Image: function () { return nothing(); },
    Audio: function () { return nothing(); },
    innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
    console: { log() {}, info() {}, debug() {}, warn() {}, error() {} }
  };
  for (const [name, value] of Object.entries(page)) {
    Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
  }
  for (const [name, code] of files) {
    vm.runInThisContext(code, { filename: name });
    /* painting the surfaces pixel by pixel takes minutes, and none is seen */
    if (name === 'js/textures.js') globalThis.RC.textures = nothing();
  }

  const RC = globalThis.RC, THREE = globalThis.THREE;
  const handlers = new Map(), kinds = new Map(), peers = [], walkers = new Map();
  let out = [];
  RC.app = { getState: () => 'play', setState() {} };
  RC.headless = true;
  RC.lan = {
    id: 1, role: 'host', peers,
    define: (type, kind) => kinds.set(type, kind),
    on: (type, fn) => handlers.set(type, (handlers.get(type) || []).concat(fn)),
    send: (type, data, to) => out.push([type, data, to])
  };
  RC.lanMotion.player = id => walkers.get(id) || null;
  const scene = new THREE.Scene();
  RC.core.scene = scene;
  RC.world.init(scene);
  RC.car.init(scene);
  RC.car.mesh.visible = false;
  RC.traffic.init(scene);
  RC.police.init(scene);
  RC.emergency.init();
  RC.lanPopulation.init();
  RC.lanVehicleCrew.init();
  RC.lanTrafficEntry.init();
  RC.lanVehicleCondition.init();
  RC.lanVehicleCondition.netOf = seat => (cars.find(c => c[0] === seat) || [])[8];
  /* nobody here watches them climb out: they are simply gone */
  RC.driverExtraction.watch = mesh => (mesh.crew || []).forEach(RC.models.vehicleCrew.vacate);
  /* the town itself never moves: place it once */
  scene.updateMatrixWorld(true);
  scene.getObjectByName('world').matrixWorldAutoUpdate = false;
  const fights = fighting(RC);
  let cars = [];

  /* sheds and garages are in no list: only the built town has them all */
  parentPort.postMessage([['outbuildings',
    RC.buildingRegistry.near(new THREE.Vector3(), 5000)
      .filter(entry => entry.body.userData.plan && entry.body.userData.plan.outbuilding)
      .map(({ id, body }) => {
        const at = body.getWorldPosition(new THREE.Vector3()), plan = body.userData.plan;
        return [id, { x: at.x, z: at.z, half: Math.ceil(Math.hypot(plan.w, plan.d) / 2) }];
      })]]);

  const here = new THREE.Vector3();
  const emit = (type, data, from) => (handlers.get(type) || []).forEach(fn => fn(data, from));
  let anchor = null, last = null, steps = 0;

  /* who is in the city now: rows of [id, x, y, z, h, pose, m] */
  function players(rows) {
    walkers.clear();
    rows.forEach(([id, x, y, z, h, pose, m]) => walkers.set(id, { x, y, z, h, pose, m }));
    for (let i = peers.length - 1; i >= 0; i--) {
      if (walkers.has(peers[i])) continue;
      const [gone] = peers.splice(i, 1);
      emit('leave', gone);
    }
    walkers.forEach((w, id) => {
      if (peers.includes(id)) return;
      peers.push(id);
      emit('join', id);
    });
  }

  /* the one the game takes for the host: kept while he stays */
  function stand() {
    if (!walkers.has(anchor)) anchor = peers[0];
    const w = walkers.get(anchor);
    here.set(w.x, w.y, w.z);
    const car = RC.car.state;
    car.pos.copy(here);
    car.heading = w.h;
    car.speed = 0;
    const me = RC.player.state;
    me.mode = 'foot';
    me.pos = here;
    me.heading = w.h;
  }

  const surveyed = new Set();
  let measuring = null;        /* { id, job }: the home being measured */

  /* the home not yet measured that a player is nearest to */
  function wanted() {
    let best = null, near = Infinity;
    for (const h of RC.homes.list) {
      if (surveyed.has(h.id)) continue;
      for (const w of walkers.values()) {
        const d = Math.hypot(w.x - h.shell.position.x, w.z - h.shell.position.z) - h.over;
        if (d < survey && d < near) [best, near] = [h, d];
      }
    }
    return best;
  }

  /* its rooms are made to be measured, which takes a while: over several
     steps, so that the town goes on meanwhile */
  function measure() {
    if (!measuring) {
      const home = wanted();
      if (!home) return;
      surveyed.add(home.id);
      measuring = { id: home.id, job: RC.homes.survey(home) };
    }
    const end = performance.now() + budget;
    try {
      let next;
      do next = measuring.job.next(); while (!next.done && performance.now() < end);
      if (!next.done) return;
      out.push(['home', next.value]);
    } catch (e) { real.error('No survey of ' + measuring.id, e); }
    measuring = null;
  }

  function advance(dt) {
    if (!peers.length) return;
    stand();
    if (steps++ % 4 === 0) scene.updateMatrixWorld();
    RC.traffic.update(dt);
    RC.pedestrians.update(dt);
    RC.emergency.update(dt);
    RC.police.update(dt);
    RC.lanTrafficEntry.update();
    RC.lanVehicleCondition.update(dt);
    RC.lanPopulation.update(dt);
    fights.update(dt, cars);
    measure();
  }

  /* the buildings a blast gets at, by the game's own cover */
  function sight({ id, at, radius }) {
    const point = new THREE.Vector3(at.x, at.y, at.z);
    const ids = RC.buildingRegistry.near(point, radius).filter(entry =>
      RC.buildingDamage.exposed(entry, point, radius,
        (body, near) => RC.blast.clear(point, near, body))).map(entry => entry.id);
    parentPort.postMessage([['sight', { id, ids }]]);
  }

  parentPort.on('message', ([type, data, from]) => {
    /* a test drives the town forward itself, n steps of one step each,
       instead of waiting for them in real time; the host never asks.
       It answers 'stepped' with the ask's number when the steps are done,
       so a test never stands more than one ask behind */
    if (type === 'step') {
      for (let i = 0; i < data; i++) advance(step / 1000);
      if (out.length) parentPort.postMessage(out);
      out = [];
      parentPort.postMessage([['stepped', from]]);
      return;
    }
    if (type === 'players') {
      cars = data.cars;
      return players(data.walkers);
    }
    if (type === 'sight') return sight(data);
    if (type === 'warhead') return peers.length && fights.warhead(data);
    /* a player has got into that car: it is the town's no longer */
    if (type === 'taken') {
      RC.lanTrafficEntry.driven(data);
      const list = RC.traffic.vehicles;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].net !== data) continue;
        RC.traffic.removeVehicle(list[i]);
        list.splice(i, 1);
      }
      return;
    }
    const kind = kinds.get(type);
    const clean = kind && walkers.has(from) ? kind.valid(data) : null;
    /* 0 is a word too: a punch, or one who is back from the dead */
    if (clean !== null && clean !== undefined) emit(type, clean, from);
  });
  every(() => {
    const now = performance.now();
    const dt = last === null ? step / 1000 : Math.min((now - last) / 1000, 0.1);
    last = now;
    try {
      advance(dt);
    } catch (e) {
      real.error(e);
      throw e;
    }
    if (out.length) parentPort.postMessage(out);
    out = [];
  }, step);
}

/* the game's files, in the page's order */
function gameFiles(read) {
  const load = name => {
    const code = read(name);
    if (!code) throw new Error('The game is missing ' + name);
    return String(code);
  };
  const scripts = load('index.html').matchAll(/(?:data-src|src)="(js\/[^"]+)"/g);
  return [...scripts].map(m => m[1]).filter(name => !NOT.test(name)).map(name => [name, load(name)]);
}

/* walkers: id -> where each player is; send(type, data, id) to one of them,
   to all without an id; cars() as vehicles.js's driven();
   surveyed(home) for each home near a player, once (js/homes.js survey).
   built([id, { x, z, half }]) once: the town's sheds and garages.
   warhead(at, seat) when the city's has gone off.
   sight(at, radius, done): done(ids) of the buildings a blast there gets at,
   or done() with no thread to ask.
   The thread starts with the first player. */
function create({ read, walkers, send, cars = () => [], surveyed = () => {}, built = () => {}, log = () => {} }) {
  let thread = null, over = false, empty = true, asked = 0, askedStep = 0;
  const asking = new Map();      /* number -> done, not yet answered */
  const stepped = new Map();     /* hurry ask number -> done */

  function stopped(e) {
    if (over) return;
    over = true;
    asking.forEach(done => done());
    asking.clear();
    stepped.forEach(done => done());
    stepped.clear();
    /* the players keep their city; it only stops being lived in */
    log('The town\'s traffic and police have stopped: ' + (e && e.message || e));
  }

  function start() {
    try {
      thread = new Worker('(' + town + ')(' + combat.inTown + ')', { eval: true, stderr: false,
        workerData: { files: gameFiles(read), step: STEP, survey: SURVEY, budget: MEASURE } });
    } catch (e) { return stopped(e); }
    thread.on('message', batch => {
      if (over) return;
      batch.forEach(([type, data, to]) => {
        if (type === 'stepped') {
          const done = stepped.get(data);
          stepped.delete(data);
          if (done) done();
          return;
        }
        if (type === 'home') return surveyed(data);
        if (type === 'outbuildings') return built(data);
        if (type !== 'sight') return send(type, data, to);
        asking.get(data.id)(data.ids);
        asking.delete(data.id);
      });
    });
    thread.on('error', stopped);
    thread.on('exit', () => stopped('its thread ended'));
    thread.unref();
  }

  function tick() {
    if (over || empty && !walkers.size) return;
    if (!thread) start();
    if (!thread) return;
    empty = !walkers.size;
    thread.postMessage(['players', { cars: cars(), walkers: [...walkers].map(([id, w]) =>
      [id, w.x, w.y || 0, w.z, w.h, w.pose, w.m]) }]);
  }

  /* what a player tells the town, such as a crime */
  function message(id, type, data) {
    if (thread && !over) thread.postMessage([type, data, id]);
  }

  /* tests fast-forward the town: n steps at once, not in real time.
   * The promise ends when the thread has done them, so a test never
   * stands more than one ask behind the town */
  function hurry(steps) {
    if (!thread || over) return Promise.resolve();
    return new Promise(done => {
      stepped.set(++askedStep, done);
      thread.postMessage(['step', steps, askedStep]);
    });
  }

  function sight(at, radius, done) {
    if (!thread || over) return done();
    asking.set(++asked, done);
    thread.postMessage(['sight', { id: asked, at, radius }]);
  }

  /* the city's warhead has gone off at `at`, armed by that seat */
  function warhead(at, seat) {
    if (thread && !over) thread.postMessage(['warhead', { at, seat }]);
  }

  function taken(net) {
    if (thread && !over) thread.postMessage(['taken', net]);
  }

  function stop() {
    over = true;
    if (thread) thread.terminate();
  }

  return { tick, message, hurry, sight, warhead, taken, stop, STEP };
}

module.exports = { create, gameFiles };
