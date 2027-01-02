/* node --test — missions and jobs a dedicated city holds for its players. */
'use strict';
const test = require('./helpers/test.js');
const assert = require('node:assert');
const path = require('node:path');
const web = require('../lan-host/server.js');
const rules = require('../lan-host/dedicated/rules.js');
const missions = require('../lan-host/dedicated/missions.js');
const loadScript = require('./helpers/load-script.js');

const game = rules.load(web.fromFolder(path.join(__dirname, '..')));
const pois = game.data.pois, R = game.missionRules;
const CALL = game.data.ambulanceCalls[0];
const straight = Math.hypot(CALL.stop.x - pois.hospital.x, CALL.stop.z - pois.hospital.z);

/* a city with a clock of its own; seats drive what `wheel` says */
function city() {
  let time = 1000;
  const walkers = new Map(), wheel = new Map(), heard = new Map(), players = new Map();
  const errands = missions.create(game, { walkers, driving: id => wheel.get(id) || null }, () => time);
  const session = { players, send: (p, type, d) => heard.get(p.id).push([type, JSON.parse(JSON.stringify(d))]) };
  function run(seconds) {
    for (let left = Math.round(seconds * 20); left > 0; left--) { time += 50; errands.tick(session); }
  }
  function join(id, key = 'browser number ' + id) {
    const player = { id, key };
    players.set(id, player);
    heard.set(id, heard.get(id) || []);
    walkers.set(id, { x: 0, z: 0 });
    errands.join(session, player);
    return {
      player,
      at(spot, model) {
        walkers.set(id, { x: spot.x, z: spot.z });
        if (model) wheel.set(id, model);
        else wheel.delete(id);
        run(0.6);                                /* long enough to stand */
      },
      say: (...word) => errands.message(session, player, word),
      leave() {
        players.delete(id);
        walkers.delete(id);
        wheel.delete(id);
        errands.leave(player);
      },
      now: () => heard.get(id).filter(m => m[0] === 'errands').at(-1)?.[1],
      paid: () => heard.get(id).filter(m => m[0] === 'errandpaid').map(m => m[1])
    };
  }
  return { join, run, errands };
}

test('a mission is taken at its giver, done at its goal and paid once', () => {
  const c = city(), a = c.join(2);
  a.at(pois.clinic, 'sedan');
  a.say('start', 'specialDelivery');
  assert.strictEqual(a.now().quest, null, 'far from the shop');
  a.at(pois.shop, 'sedan');
  a.say('start', 'specialDelivery');
  assert.deepStrictEqual(a.now().quest, ['specialDelivery', false, null]);
  a.say('step');
  assert.deepStrictEqual(a.paid(), [], 'not at the blue house');
  a.at(pois.blueHouse);
  a.say('step');
  assert.deepStrictEqual(a.paid(), [], 'on foot, and it is a drive');
  a.at(pois.blueHouse, 'sedan');
  a.say('step');
  a.say('step');
  assert.deepStrictEqual(a.paid(), [['quest', 'specialDelivery']]);
});

test('a parcel is picked up and delivered on foot, and each has their own', () => {
  const c = city(), a = c.join(2), b = c.join(6);
  a.at(pois.shop);
  a.say('start', 'cornerStoreRun');
  a.at(pois.station);
  a.say('step');
  assert.strictEqual(a.now().quest[1], false, 'no parcel yet');
  a.at(pois.shop);
  a.say('step');
  assert.strictEqual(a.now().quest[1], true);
  b.at(pois.station);
  b.say('step');
  assert.deepStrictEqual(b.paid(), [], 'the sixth player cannot finish it');
  a.at(pois.station);
  a.say('step');
  assert.strictEqual(a.paid().length, 1);
});

test('the escort ambulance drives in the city and waits for its follower', () => {
  const c = city(), a = c.join(2);
  a.at(pois.hospital, 'sedan');
  a.say('start', 'ambulanceEscort');
  const first = a.now().quest[2];
  c.run(3);
  const later = a.now().quest[2];
  assert.ok(Math.hypot(later[0] - first[0], later[1] - first[1]) > 20, 'it set off');
  c.run(30);
  const held = a.now().quest[2];
  c.run(5);
  assert.deepStrictEqual(a.now().quest[2], held, 'he fell behind');
  a.at(pois.clinic, 'sedan');
  a.say('step');
  assert.deepStrictEqual(a.paid(), [], 'the ambulance is not there yet');
  for (let i = 0; i < 400; i++) {              /* now he keeps up */
    const [x, z, , arrived] = a.now().quest[2];
    if (arrived) break;
    a.at({ x, z }, 'sedan');
  }
  a.at(pois.clinic, 'sedan');
  a.say('step');
  assert.deepStrictEqual(a.paid(), [['quest', 'ambulanceEscort']]);
});

function onCall(c, seat) {
  const a = c.join(seat);
  a.at(pois.start, 'ambulance');
  a.say('take', ['ambulance', CALL.id, straight + 50]);
  return a;
}

test('a call is only for an ambulance, over a way that can be', () => {
  const c = city(), a = c.join(2);
  a.at(pois.start, 'sedan');
  a.say('take', ['ambulance', CALL.id, straight + 50]);
  assert.strictEqual(a.now().job, null);
  a.at(pois.start, 'ambulance');
  for (const metres of [straight - 10, 1e6, NaN]) {
    a.say('take', ['ambulance', CALL.id, metres]);
    assert.strictEqual(a.now().job, null);
  }
  a.say('take', ['ambulance', 'nowhere', straight]);
  assert.strictEqual(a.now().job, null);
});

test('the patient has to be loaded and unloaded there, in time enough, and is paid once', () => {
  const c = city(), a = onCall(c, 2);
  a.say('work');
  a.say('done', 1);
  assert.strictEqual(a.now().job.phase, 0, 'not at the patient');
  a.at(CALL.stop, 'ambulance');
  a.say('done', 1);
  assert.strictEqual(a.now().job.phase, 0, 'never began');
  a.say('work');
  c.run(2);
  a.say('done', 1);
  assert.strictEqual(a.now().job.phase, 0, 'too soon');
  a.at(pois.start, 'ambulance');       /* drove off in the middle of it */
  c.run(10);
  a.say('done', 1);
  assert.strictEqual(a.now().job.phase, 0, 'broken off');
  a.at(CALL.stop, 'ambulance');
  a.say('work');
  c.run(7);
  a.say('done', 0.9);
  assert.strictEqual(a.now().job.phase, 1);
  a.say('comfort', 0.5);
  a.say('comfort', 1);
  assert.strictEqual(a.now().job.comfort, 0.5, 'a ride does not get smoother again');
  a.say('work');
  c.run(5);
  a.say('done', 0.5);
  assert.strictEqual(a.now().job.phase, 1, 'not at the hospital');
  a.at(pois.hospital, 'ambulance');
  a.say('work');
  c.run(4);
  a.say('done', 1);
  a.say('done', 0.5);
  a.say('done', 0.5);
  assert.deepStrictEqual(a.paid(), [['job', 'ambulance', R.ambulancePay(R.ambulanceFare(straight + 50), 0.5)]]);
});

test('the fifth player comes back to the job after another left, with the time that is left', () => {
  const c = city(), first = c.join(2);
  [3, 4, 5].forEach(seat => c.join(seat));
  const fifth = onCall(c, 6);
  fifth.at(CALL.stop, 'ambulance');
  fifth.say('work');
  c.run(8);
  fifth.say('done', 1);
  first.leave();
  fifth.leave();
  c.run(30);
  const back = c.join(7, fifth.player.key);
  assert.strictEqual(back.now().job.phase, 1, 'the patient is still aboard');
  assert.strictEqual(back.now().job.left, R.AWAY - 30);
  c.run(5);
  assert.strictEqual(back.now().job.left, R.AWAY - 35, 'on foot it goes on counting');
  back.at(pois.start, 'ambulance');
  c.run(1);
  assert.strictEqual(back.now().job.left, R.AWAY);
});

test('a job runs out while nobody is there to see it', () => {
  const c = city(), a = onCall(c, 2);
  a.leave();
  c.run(R.AWAY + 2);
  assert.strictEqual(c.errands.records.size, 0);
  assert.strictEqual(c.join(3, a.player.key).now(), undefined);
});

test('a fare is a ride to somewhere, in a car with a seat', () => {
  const c = city(), a = c.join(2), goal = [pois.clinic.x, pois.clinic.z];
  const metres = Math.hypot(goal[0] - pois.start.x, goal[1] - pois.start.z) + 20;
  const take = () => a.say('take', ['taxi', goal, metres, 'Kim', 'the clinic']);
  a.at(pois.start, 'motorbike');
  take();
  assert.strictEqual(a.now().job, null);
  a.at(pois.start, 'own');
  take();
  a.say('work');
  c.run(0.6);
  a.say('done', 1);
  assert.strictEqual(a.now().job.phase, 1);
  a.say('work');
  a.say('done', 1);
  assert.deepStrictEqual(a.paid(), [], 'not there yet');
  a.at(pois.clinic, 'own');
  a.say('work');
  c.run(0.5);
  a.say('done', 1);
  assert.deepStrictEqual(a.paid(), [['job', 'taxi', R.taxiPay(R.taxiFare(metres), 1)]]);
});

test('over real sockets the fifth player keeps the job through a reconnect', async t => {
  const dedicated = require('../lan-host/dedicated/index.js');
  const vm = require('node:vm'), fs = require('node:fs');
  const read = web.fromFolder(path.join(__dirname, '..'));
  const host = dedicated.create({ read, name: 'Test town', capacity: 8, town: false });
  let port;
  const server = web.create({ read, hosts: () => ['127.0.0.1:' + port], city: () => host });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  port = server.address().port;
  t.after(() => { host.stop(); server.close(); server.closeAllConnections(); });
  const until = async check => {
    for (let i = 0; i < 300; i++) { if (check()) return; await new Promise(done => setTimeout(done, 10)); }
    assert.fail('waited in vain for ' + check);
  };
  class Socket extends WebSocket {
    constructor(url) { super(url, { headers: { origin: 'http://127.0.0.1:' + port } }); }
  }
  /* the browser's own session and mission adapters */
  function browser() {
    const window = { RC: {} };
    vm.createContext(Object.assign(window, { window, performance, crypto, WebSocket: Socket, setTimeout, clearTimeout }));
    for (const file of ['js/lan/motion.js', 'js/lan/session.js', 'js/lan/mission-state.js']) {
      loadScript.run(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), window);
    }
    window.RC.lanMissions.init();
    return window.RC;
  }
  const url = 'ws://127.0.0.1:' + port + '/city';
  const all = [1, 2, 3, 4, 5].map(browser);
  for (const RC of all) { RC.lan.enter(url); await until(() => RC.lan.id); }
  const fifth = all[4];
  assert.strictEqual(fifth.lan.id, 6);
  fifth.lanMissions.claim(['start', 'cornerStoreRun']);
  await new Promise(done => setTimeout(done, 50));
  assert.strictEqual(fifth.lanMissions.state().quest, null, 'not at the shop yet');
  fifth.lan.send('at', [Math.round(pois.shop.x * 100), Math.round(pois.shop.z * 100)]);
  await new Promise(done => setTimeout(done, 700));
  fifth.lanMissions.claim(['start', 'cornerStoreRun']);
  await until(() => fifth.lanMissions.state().quest);
  all[0].lan.leave();
  fifth.lan.leave();
  await until(() => host.session.players.size === 3);
  fifth.lan.enter(url);
  await until(() => fifth.lan.id && fifth.lanMissions.state().quest);
  assert.strictEqual(fifth.lanMissions.state().quest[0], 'cornerStoreRun');
});

/* the game's own js/jobs.js, told what the city says and telling it back */
function browser(c, a, errand) {
  const fs = require('node:fs'), vm = require('node:vm');
  const window = { RC: {
    lan: { role: 'guest' }, app: { getState: () => 'play' }, arrest: { active: false },
    lanMissions: { shared: () => true, state: () => a.now(), claim: word => a.say(...Array.from(word)) },
    missionRules: R, save: { addWallet() {} }, core: { input: { keys: {} }, scene: { add() {} } },
    missions: { busy: () => false, active: () => false, makeMarker: () => ({ position: { set() {} } }) },
    player: { down: false, state: { mode: 'driving' }, touch: () => false },
    car: { state: { pos: { x: 0, z: 0 } } }, police: { state: { wanted: 0 } }
  } };
  vm.createContext(Object.assign(window, { window, addEventListener() {},
    document: { body: { appendChild() {} }, createElement: () => ({ style: {}, setAttribute() {} }) } }));
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/interact-prompt.js'), 'utf8'), window);
  loadScript.run(fs.readFileSync(path.join(__dirname, '../js/jobs.js'), 'utf8'), window);
  const jobs = window.RC.jobs;
  const kind = { name: 'ambulance', update() {}, prompt: () => null, errand: () => errand,
    end() { jobs.finish(kind); }, paid() {}, restore: () => false };
  jobs.add(kind);
  jobs.start(kind, { objective: () => '', target: () => null });
  return seconds => {
    for (let i = 0; i < seconds * 10; i++) { c.run(0.1); jobs.update(0.1); }
  };
}

test('the browser and the city carry a call through to the pay', () => {
  const c = city(), a = onCall(c, 2), errand = { working: false, level: 0, comfort: 1 };
  const play = browser(c, a, errand);
  a.at(CALL.stop, 'ambulance');
  errand.working = true;                                  /* the cot goes out */
  play(7);
  Object.assign(errand, { working: false, level: 1 });    /* the patient is aboard */
  play(1);
  assert.strictEqual(a.now().job.phase, 1);
  a.at(pois.hospital, 'ambulance');
  errand.working = true;
  play(4);
  Object.assign(errand, { working: false, level: 2 });    /* and handed over */
  play(1);
  assert.strictEqual(a.paid().length, 1);
});
