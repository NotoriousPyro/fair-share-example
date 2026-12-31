/* Real Car — what the police can see, on the maps and in the stars.
 *
 * RC.policeRadar = { phase(), draw(ctx, project) }
 *
 * draw() lays every officer's view on a 2D map, cut off where walls and
 * vehicles cut it off (the rays of js/police-sight.js). project({x, z})
 * gives the map pixel, or null where the point is off the map's world.
 * phase() says what the police are doing about him: '' nothing,
 * 'investigate' on their way but not yet seen him, 'chase' in sight,
 * 'search' lost him. The stars show it. */
window.RC = window.RC || {};
RC.policeRadar = (function () {
  'use strict';

  var REFRESH = 400;     /* ms a clipped view is kept before it is cast again */
  var LOST = 700;        /* ms out of every view before it counts as lost */
  var NEAR = 320;        /* m: no view further off is cast */
  var views = new WeakMap(), seen = false, lastSeenAt = -Infinity;

  /* fill, edge: looking for him; sees him; not yet seen */
  var COLOURS = {
    search: ['rgba(255,190,50,0.28)', 'rgba(255,205,90,0.85)'],
    chase: ['rgba(255,55,70,0.34)', 'rgba(255,100,110,0.95)'],
    investigate: ['rgba(90,170,255,0.26)', 'rgba(140,200,255,0.85)']
  };

  function phase() {
    var police = RC.police;
    if (!police || !police.state.wanted) {
      seen = false;
      return '';
    }
    /* a guest has the host's stars but casts no rays of its own */
    if (RC.lanPopulation && RC.lanPopulation.guest()) return 'chase';
    var now = performance.now();
    if ((RC.policeSight.visible && !police.state.searching) || (RC.arrest && RC.arrest.active)) {
      seen = true;
      lastSeenAt = now;
    }
    if (!seen) return 'investigate';
    return now - lastSeenAt < LOST ? 'chase' : 'search';
  }

  /* has the officer moved or turned away from the view last cast */
  function outdated(c, view) {
    var turn = Math.atan2(Math.sin(c.yaw - view.yaw), Math.cos(c.yaw - view.yaw));
    return Math.abs(turn) > 0.2 || Math.hypot(c.eye.x - view.eye.x, c.eye.z - view.eye.z) > 2;
  }

  /* Cast the view that has waited longest, one a call: the rays are the
     dear part, and a phone draws this map many times a second. */
  function refresh(cones, from, now) {
    var due = null, oldest = now - REFRESH;
    for (var i = 0; i < cones.length; i++) {
      var c = cones[i];
      if (c.unit && c.unit.air) continue;
      if (Math.hypot(c.eye.x - from.x, c.eye.z - from.z) > NEAR) continue;
      var view = views.get(c);
      var at = !view ? -Infinity : outdated(c, view) ? view.at - REFRESH : view.at;
      if (at < oldest) { oldest = at; due = c; }
    }
    if (!due) return;
    /* Eye and outline stay where they were cast: moved or turned with the
       car, the wall's cut-off would move too and show sight through it. */
    views.set(due, {
      at: now, yaw: due.yaw, eye: { x: due.eye.x, z: due.eye.z },
      arc: RC.policeSight.outline(due).map(function (p) { return { x: p.x, z: p.z }; })
    });
  }

  /* the helicopter: where its light falls */
  function spot(ctx, at, visible, mood) {
    if (!at) return;
    var colours = COLOURS[visible ? 'chase' : mood === 'chase' ? 'search' : mood];
    ctx.beginPath();
    ctx.arc(at.x, at.y, 9, 0, Math.PI * 2);
    ctx.fillStyle = colours[0];
    ctx.strokeStyle = colours[1];
    ctx.fill();
    ctx.stroke();
  }

  function draw(ctx, project) {
    var sight = RC.policeSight;
    if (!sight || !sight.cones.length) return;
    var ps = RC.player && RC.player.state;
    var from = ps && ps.mode !== 'driving' && ps.pos ? ps.pos : RC.car.state.pos;
    refresh(sight.cones, from, performance.now());
    var mood = phase() || 'investigate';
    ctx.save();
    ctx.lineWidth = 1;
    ctx.lineJoin = 'round';
    sight.cones.forEach(function (c) {
      if (c.unit && c.unit.air) return spot(ctx, project(c.unit.aim), c.visible, mood);
      var view = views.get(c), eye = view && project(view.eye);
      if (!eye) return;
      ctx.beginPath();
      ctx.moveTo(eye.x, eye.y);
      view.arc.forEach(function (p) {
        var q = project(p);
        if (q) ctx.lineTo(q.x, q.y);
      });
      ctx.closePath();
      var colours = COLOURS[c.visible ? 'chase' : mood === 'chase' ? 'search' : mood];
      ctx.fillStyle = colours[0];
      ctx.strokeStyle = colours[1];
      ctx.fill();
      ctx.stroke();
    });
    ctx.restore();
  }

  return { phase: phase, draw: draw };
})();
