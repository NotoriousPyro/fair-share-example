/* node --test — drivers signal their planned turn on the approach to a
 * junction and yield before turning left across oncoming traffic. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const fs = require('node:fs');
const vm = require('node:vm');
const loadScript = require('./helpers/load-script.js');

/* a small graph: A(0,0) — B(100,0) — C(100,-100) north of B,
 * D(100,100) south of B, E(200,0) east of B.
 * East is +x, north is -z. */
function load() {
  const window = { RC: {} };
  const context = vm.createContext({ window, RC: window.RC, console });
  loadScript.run(fs.readFileSync(`${__dirname}/../js/traffic-junctions.js`, 'utf8'), context);
  const RC = window.RC;
  RC.data = { graph: { nodes: {
    A: { x: 0, z: 0, class: 'city' },
    B: { x: 100, z: 0, class: 'city' },
    C: { x: 100, z: -100, class: 'city' },
    D: { x: 100, z: 100, class: 'city' },
    E: { x: 200, z: 0, class: 'city' }
  }, edges: [] } };
  const lamps = [];
  RC.models = { trafficIndicators: { intend: (v, side) => lamps.push(side) } };
  return { RC, lamps, junctions: RC.trafficJunctions };
}

/* a car heading east on edge A-B, dir 1, approaching node B */
function car(over) {
  return Object.assign({
    edge: { a: 'A', b: 'B', class: 'street' }, dir: 1,
    x: 50, z: 0, fx: 1, fz: 0, speed: 8,
    mesh: { userData: {} }, trip: null
  }, over);
}

/* an oncoming car heading west on edge E-B, dir -1, approaching node B */
function oncoming(over) {
  return Object.assign({
    edge: { a: 'B', b: 'E', class: 'street' }, dir: -1,
    x: 130, z: 0, fx: -1, fz: 0, speed: 10,
    mesh: { userData: {} }
  }, over);
}

/* trip path: turn north onto B-C (left) or south onto B-D (right) */
const leftPath = [{ e: { a: 'B', b: 'C', class: 'street' }, dir: 1 }];
const rightPath = [{ e: { a: 'B', b: 'D', class: 'street' }, dir: 1 }];

test('the planned turn side is read from the trip path and the graph', () => {
  const { junctions } = load();
  const v = car({ trip: { path: leftPath } });
  assert.strictEqual(junctions.plannedSide(v), 'left', 'east to north is left');
  v.trip.path = rightPath;
  assert.strictEqual(junctions.plannedSide(v), 'right', 'east to south is right');
  v.trip.path = [];
  assert.strictEqual(junctions.plannedSide(v), null, 'no path: no turn');
  v.trip = null;
  assert.strictEqual(junctions.plannedSide(v), null, 'no trip: no plan');
});

test('signals the planned turn on approach, once, and cancels when the plan changes', () => {
  const { junctions, lamps } = load();
  const v = car({ trip: { path: leftPath } });
  /* far away: no signal */
  junctions.approach(v, 50, 'B', { x: 1, z: 0 }, []);
  assert.deepStrictEqual(lamps, []);
  /* within range: signal left */
  junctions.approach(v, 25, 'B', { x: 1, z: 0 }, []);
  assert.deepStrictEqual(lamps, ['left']);
  /* same side again: no repeat call */
  junctions.approach(v, 20, 'B', { x: 1, z: 0 }, []);
  assert.deepStrictEqual(lamps, ['left']);
  /* plan changes to right: re-signal */
  v.trip.path = rightPath;
  junctions.approach(v, 15, 'B', { x: 1, z: 0 }, []);
  assert.deepStrictEqual(lamps, ['left', 'right']);
  /* plan changes to straight: cancel */
  v.trip.path = [];
  junctions.approach(v, 10, 'B', { x: 1, z: 0 }, []);
  assert.deepStrictEqual(lamps, ['left', 'right', null]);
});

test('the turn taking over releases the approach signal without clearing it', () => {
  const { junctions, lamps } = load();
  const v = car({ trip: { path: leftPath } });
  junctions.approach(v, 25, 'B', { x: 1, z: 0 }, []);
  assert.deepStrictEqual(lamps, ['left']);
  /* the turn curve starts: the indicator system links intentCurve */
  v.turn = { u: 0.1 };
  junctions.approach(v, 5, 'B', { x: 1, z: 0 }, []);
  /* no intend() call — the lamps stay as the indicator system left them */
  assert.deepStrictEqual(lamps, ['left']);
  assert.strictEqual(v.junctionSignal, null, 'released for the turn');
});

test('a finished approach cancels beyond the 45 m call gate', () => {
  const { junctions, lamps } = load();
  const v = car({ trip: { path: leftPath } });
  junctions.approach(v, 25, 'B', { x: 1, z: 0 }, []);
  v.trip.path = [];
  junctions.approach(v, 60, 'B', { x: 1, z: 0 }, []);
  assert.deepStrictEqual(lamps, ['left', null]);
  assert.strictEqual(v.junctionSignal, null);
  const source = fs.readFileSync(`${__dirname}/../js/traffic.js`, 'utf8');
  const call = source.indexOf('RC.trafficJunctions.approach(v, distToNode');
  const gate = source.indexOf('if (distToNode < (merge ? 75 : 45))');
  assert.ok(call >= 0 && gate >= 0 && call < gate,
    'the helper must run beyond 45 m so it can cancel a stale signal');
});

test('a left turn yields to oncoming traffic too close to cross', () => {
  const { junctions } = load();
  const v = car({ trip: { path: leftPath } });
  const o = oncoming();
  /* oncoming is 30 m from B, doing 10 m/s: 3 s away — outside the 2.2 s gap */
  let r = junctions.approach(v, 20, 'B', { x: 1, z: 0 }, [o]);
  assert.strictEqual(r, null, 'far enough: no hold');
  /* oncoming closes to 15 m: 1.5 s away — inside the gap */
  o.x = 115;
  r = junctions.approach(v, 20, 'B', { x: 1, z: 0 }, [o]);
  assert.ok(r && r.hold === true, 'too close: hold');
});

test('no yield for a stopped oncoming car, one also turning left, or an emergency', () => {
  const { junctions } = load();
  const v = car({ trip: { path: leftPath } });
  const o = oncoming({ x: 115 });
  /* stopped: no hazard */
  o.speed = 0;
  assert.strictEqual(junctions.approach(v, 20, 'B', { x: 1, z: 0 }, [o]), null);
  /* also signalling left: crosses nothing of ours */
  o.speed = 10;
  o.indicatorIntent = 'left';
  assert.strictEqual(junctions.approach(v, 20, 'B', { x: 1, z: 0 }, [o]), null);
  /* emergency vehicle: no early signal, no yield */
  o.indicatorIntent = null;
  const ambo = car({ trip: { path: leftPath }, emergency: true });
  assert.strictEqual(junctions.approach(ambo, 20, 'B', { x: 1, z: 0 }, [o]), null);
  const siren = car({ trip: { path: leftPath } });
  siren.mesh.userData.sirenActive = true;
  assert.strictEqual(junctions.approach(siren, 20, 'B', { x: 1, z: 0 }, [o]), null);
});

test('a right turn never yields to oncoming', () => {
  const { junctions } = load();
  const v = car({ trip: { path: rightPath } });
  const o = oncoming({ x: 110 });
  assert.strictEqual(junctions.approach(v, 20, 'B', { x: 1, z: 0 }, [o]), null);
});
