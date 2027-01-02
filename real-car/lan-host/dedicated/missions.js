/* Missions and jobs of a city with no host player. Each player has their own,
 * kept here under their browser's key, so it is there when they come back. A
 * browser only claims what happened; the server checks the claim against
 * where it has the player, runs the countdowns and the escort ambulance, and
 * pays once. The rules are the game's (js/mission-rules.js). */
'use strict';

const MOST = 500;                 /* records at once */
const SPEED_OVER = 250;           /* ms a speed is measured over */
const STOPPED = 5;                /* km/h */
const ESCORT_ROOM = 12;           /* m, as the browser keeps clear of the camera */
const TELL = { escort: 200, countdown: 1000 };   /* ms between word of what moves */
const AT_PATIENT = 12, AT_HOSPITAL = 80, AT_DOOR = 16, AT_FARE = 22;   /* m */
const MIN_TRIP = 150, MAX_TRIP = 2000;           /* m, a fare or a patient's way */
/* s the work at either end takes in the browser, less what messages differ */
const WORK = { ambulance: [6.5, 3], taxi: [0.5, 0.3] };

const number = (v, low, high) => typeof v === 'number' && v >= low && v <= high;
const label = v => typeof v === 'string' && v.length <= 48;
const away = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/* driving(seat): the kind of vehicle that seat drives, or null */
function create(game, { walkers, driving }, now = Date.now) {
  const rules = game.missionRules, pois = game.data.pois;
  const quests = game.data.missions.quests, calls = game.data.ambulanceCalls;
  const records = new Map(), pace = new Map();
  let ticked = now();

  const keyOf = player => player.key || 'seat ' + player.id;
  const fits = (kind, model) => !!model &&
    (kind === 'ambulance' ? model === 'ambulance' : rules.taxiFits(model));
  const kmh = id => pace.has(id) ? pace.get(id).kmh : Infinity;

  function who(player) {
    const pos = walkers.get(player.id);
    return pos && { pos, foot: !driving(player.id), kmh: kmh(player.id), model: driving(player.id) };
  }

  function view({ quest, job }) {
    const amb = quest && quest.amb;
    return {
      quest: quest ? [quest.q.id, quest.picked, amb ?
        [amb.x, amb.z, amb.heading, amb.arrived] : null] : null,
      job: job ? { kind: job.kind, phase: job.phase, call: job.call, goal: job.goal, name: job.name,
        place: job.place, fare: job.fare, comfort: job.comfort, working: !!job.working, left: Math.ceil(job.left - 0.001) } : null
    };
  }

  function tell(session, player, record) {
    record.told = now();
    session.send(player, 'errands', view(record));
    if (!record.quest && !record.job) records.delete(keyOf(player));
  }

  function escort(player) {
    const route = rules.escortRoute(pois, game.data.graph.nodes, null, rules.LANE);
    const at = walkers.get(player.id);
    if (rules.within(at, pois.hospital)) rules.clearStart(route, at, ESCORT_ROOM);
    const amb = { x: route[0].x, z: route[0].z, heading: 0, pts: route, idx: 1, arrived: false, holding: false };
    rules.face(amb, route[1]);
    return amb;
  }

  const claims = {
    /* taking a mission, or starting the one he is on over */
    start(player, record, me, id) {
      const q = quests.find(q => q.id === id);
      if (!q || record.quest && record.quest.q !== q) return false;
      if (!record.quest && (!rules.within(me.pos, pois[q.giver]) || !rules.available(q, me.foot) ||
          !me.foot && !(me.kmh < STOPPED))) return false;
      record.job = null;                /* a story mission goes first */
      record.quest = { q, picked: false, amb: q.id === 'ambulanceEscort' ? escort(player) : null };
      return true;
    },
    step(player, record, me, unused, session) {
      const quest = record.quest;
      if (!quest || !rules.reached(pois, quest.q, quest.picked, me, quest.amb)) return false;
      if (rules.step(quest.q, quest.picked) === quest.q.triggers.pickup) quest.picked = true;
      else {
        record.quest = null;
        session.send(player, 'errandpaid', ['quest', quest.q.id]);
      }
      return true;
    },
    take(player, record, me, d) {
      if (record.quest || record.job || !Array.isArray(d) || !fits(d[0], me.model)) return false;
      const [kind, what, metres, name, place] = d;
      let job, straight;
      if (kind === 'ambulance') {
        const call = calls.find(c => c.id === what);
        if (!call) return false;
        straight = away(call.stop, pois.hospital);
        job = { call: call.id };
      } else if (kind === 'taxi') {
        if (!Array.isArray(what) || !what.every(v => number(v, -1500, 1500)) ||
            !label(name) || !label(place) || !(me.kmh < STOPPED)) return false;
        job = { goal: { x: what[0], z: what[1] }, from: { x: me.pos.x, z: me.pos.z }, name, place };
        straight = away(me.pos, job.goal);
      } else return false;
      /* the server plans no routes: the way by road is about the straight one */
      if (!(straight >= MIN_TRIP) || !number(metres, straight, Math.min(MAX_TRIP, 2 * straight + 300))) return false;
      record.job = Object.assign(job, { kind, phase: 0, comfort: 1, working: 0, left: waits(kind),
        fare: kind === 'taxi' ? rules.taxiFare(metres) : rules.ambulanceFare(metres) });
      return true;
    },
    /* he has pulled up and the getting in or out begins */
    work(player, record, me) {
      const job = record.job;
      if (!job || job.working || !atSpot(job, me)) return false;
      job.working = now();
      return true;
    },
    done(player, record, me, comfort, session) {
      const job = record.job;
      if (!job || !job.working || now() - job.working < WORK[job.kind][job.phase] * 1000) return false;
      /* with the patient out on the cot, the ambulance is his to move */
      if (!(job.kind === 'ambulance' && job.phase) && !atSpot(job, me)) return false;
      rough(job, comfort);
      if (!job.phase) {
        job.phase = 1;
        job.working = 0;
      } else {
        const pay = job.kind === 'taxi' ? rules.taxiPay : rules.ambulancePay;
        record.job = null;
        session.send(player, 'errandpaid', ['job', job.kind, pay(job.fare, job.comfort)]);
      }
      return true;
    },
    comfort(player, record, me, value) {
      return !!record.job && rough(record.job, value);
    },
    drop(player, record) {
      if (!record.job) return false;
      record.job = null;
      return true;
    }
  };

  const waits = kind => kind === 'taxi' ? rules.WAITS : rules.AWAY;

  /* a ride only ever gets rougher */
  function rough(job, comfort) {
    if (!number(comfort, 0, job.comfort)) return false;
    job.comfort = comfort;
    return true;
  }

  function atSpot(job, me) {
    if (!fits(job.kind, me.model) || !(me.kmh < STOPPED)) return false;
    if (job.kind === 'taxi') {
      return job.phase ? away(me.pos, job.goal) < AT_DOOR : away(me.pos, job.from) < AT_FARE;
    }
    return job.phase ? away(me.pos, pois.hospital) < AT_HOSPITAL :
      away(me.pos, calls.find(c => c.id === job.call).stop) < AT_PATIENT;
  }

  function message(session, player, d) {
    const me = who(player);
    if (!me || !Array.isArray(d) || !Object.prototype.hasOwnProperty.call(claims, d[0])) return;
    const key = keyOf(player);
    const record = records.get(key) || { quest: null, job: null, told: 0 };
    if (!records.has(key) && records.size >= MOST) records.delete(records.keys().next().value);
    records.set(key, record);
    claims[d[0]](player, record, me, d[1], session);
    /* also after a refusal, so the browser shows what there is */
    tell(session, player, record);
  }

  function measure() {
    walkers.forEach((w, id) => {
      const was = pace.get(id);
      if (!was) return void pace.set(id, { x: w.x, z: w.z, when: now(), kmh: Infinity });
      const ms = now() - was.when;
      if (ms < SPEED_OVER) return;
      pace.set(id, { x: w.x, z: w.z, when: now(), kmh: away(w, was) / ms * 3600 });
    });
    pace.forEach((p, id) => { if (!walkers.has(id)) pace.delete(id); });
  }

  /* the countdowns run whether or not anybody is there to see them */
  function tick(session) {
    const dt = (now() - ticked) / 1000;
    ticked = now();
    measure();
    const here = new Map([...session.players.values()].map(p => [keyOf(p), p]));
    records.forEach((record, key) => {
      const player = here.get(key), me = player && who(player), { quest, job } = record;
      let moving = 0;
      if (quest && quest.amb && me && !quest.amb.arrived) {
        rules.drive(quest.amb, dt, me.pos);
        moving = TELL.escort;
      }
      if (job && !(job.working && job.phase)) {
        if (me && fits(job.kind, me.model)) {
          /* back at the wheel: the countdown he was shown is over */
          if (job.left < waits(job.kind)) moving = TELL.countdown, record.told = 0;
          job.left = waits(job.kind);
        } else {
          job.left -= dt;
          moving = TELL.countdown;
          if (job.left <= 0 || me && me.model) {    /* or he drives something else */
            record.job = null;
            if (player) tell(session, player, record);
            else if (!record.quest) records.delete(key);
            return;
          }
        }
      }
      if (player && moving && now() - record.told >= moving) tell(session, player, record);
    });
  }

  function join(session, player) {
    const record = records.get(keyOf(player));
    if (record) tell(session, player, record);
  }

  function leave(player) {
    pace.delete(player.id);
    if (!player.key) records.delete(keyOf(player));
  }

  return { message, tick, join, leave, records };
}

module.exports = { create };
