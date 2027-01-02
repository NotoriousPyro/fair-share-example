/* Real Car — mission guide: the satnav's second route, to whatever the
 * mission or job wants next, beside any route of his own.
 *
 * RC.missionGuide = {
 *   update()     every frame of play, before RC.satnav.update. Takes the
 *                objective from RC.missions.objectiveTarget()
 *   reset()      at the start of a round
 *   guided()     which of the two gives the turn instructions: RC.satnav
 *                (his own) or RC.satnav.mission
 *   stop()       the cross on those instructions: ends his own route, or
 *                quietens the mission's, whose line stays on the map
 *   resume()     turn instructions for the mission again, also beside a
 *                route of his own
 *   canResume()  whether resume() would change anything
 *   draw(ctx, project, width, height, round)   the labelled objective marker
 *                on a map; on the round radar it waits on the rim when the
 *                objective is farther than the map shows
 * }
 *
 * His own route (pin, list, coordinates) has the instructions until it ends
 * or he clears it; then the mission has them again. */
window.RC = window.RC || {};
RC.missionGuide = (function () {
  'use strict';

  var MOVED = 25;          /* m a moving objective goes before a new route */
  var BACK = 30;           /* m away again after arriving: guide him back */
  var ARRIVAL = 3000;      /* ms his own route's arrival is left standing */
  var COLOR = '#ffd21f', DARK = '#101820';

  var current = null;      /* key of the objective */
  var quiet = false;       /* he stopped its instructions */
  var aside = null;        /* target of his own route, passed over for the mission */
  var ended = { version: -1, at: 0 };   /* when his own route stopped driving */

  function objective() {
    return (RC.missions && RC.missions.objectiveTarget && RC.missions.objectiveTarget()) || null;
  }

  function me() {
    var p = RC.player && RC.player.state;
    return p && p.pos ? p.pos : RC.car.state.pos;
  }

  function start(t) {
    RC.satnav.mission.start({ x: t.x, z: t.z, name: t.name, radius: t.radius, mission: t.key });
  }

  function forget() {
    current = aside = null;
    quiet = false;
    if (RC.satnav.mission.state.target) RC.satnav.mission.stop();
  }

  function update() {
    var t = objective(), s = RC.satnav.mission.state;
    if (!t) return forget();
    if (t.key !== current) {
      current = t.key;
      quiet = false;
      start(t);
    } else if (!s.target || Math.hypot(s.target.x - t.x, s.target.z - t.z) > MOVED ||
        s.status === 'arrived' && Math.hypot(me().x - t.x, me().z - t.z) > BACK) start(t);
  }

  function ownHasWord() {
    var s = RC.satnav.state;
    if (!s.target || s.target === aside) return false;
    if (s.status === 'driving') return true;
    if (ended.version !== s.version) ended = { version: s.version, at: performance.now() };
    return performance.now() - ended.at < ARRIVAL;
  }

  function guided() {
    return ownHasWord() || quiet || !RC.satnav.mission.state.target ? RC.satnav : RC.satnav.mission;
  }

  function stop() {
    if (guided() === RC.satnav.mission) quiet = true;
    else RC.satnav.stop();
  }

  function canResume() {
    return !!objective() && guided() !== RC.satnav.mission;
  }

  function resume() {
    var t = objective();
    if (!t) return;
    current = t.key;
    quiet = false;
    aside = RC.satnav.state.target;
    start(t);
  }

  function draw(ctx, project, width, height, round) {
    var t = objective();
    if (!t) return;
    var at = project(t);
    if (!at) return;
    var x = at.x, y = at.y, off = false;
    if (round) {
      var dx = x - width / 2, dy = y - height / 2, d = Math.hypot(dx, dy), rim = width / 2 - 11;
      if (d > rim) {
        off = true;
        x = width / 2 + dx / d * rim;
        y = height / 2 + dy / d * rim;
      }
    }
    var r = height < 120 ? 5 : 7;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0);
    ctx.closePath();
    ctx.lineWidth = 4;
    ctx.strokeStyle = DARK;
    ctx.stroke();
    ctx.fillStyle = COLOR;
    ctx.fill();
    if (off) {
      /* points on, past the rim */
      ctx.rotate(Math.atan2(dy, dx));
      ctx.beginPath();
      ctx.moveTo(r + 6, 0); ctx.lineTo(r + 1, -4); ctx.lineTo(r + 1, 4);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.rotate(-Math.atan2(dy, dx));
    }
    ctx.font = 'bold ' + (height < 120 ? 9 : 11) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var half = ctx.measureText(t.name).width / 2 + 2;
    /* below the mark, or above it near the foot of the map; inside the sides */
    var ty = y > height * 0.65 ? -r - 8 : r + 8;
    var room = width / 2 - 4;
    if (round) {
      var up = y + ty - height / 2;
      room = Math.sqrt(Math.max(0, (width / 2 - 5) * (width / 2 - 5) - up * up));
    }
    room = Math.max(0, room - half);
    var tx = Math.max(width / 2 - room, Math.min(width / 2 + room, x)) - x;
    ctx.lineWidth = 3.5;
    ctx.strokeText(t.name, tx, ty);
    ctx.fillStyle = COLOR;
    ctx.fillText(t.name, tx, ty);
    ctx.restore();
  }

  return { reset: forget, update: update, guided: guided, stop: stop, resume: resume,
    canResume: canResume, draw: draw };
})();
