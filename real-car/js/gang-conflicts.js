/* One street encounter at a time. The player can pass without joining.
 * Police and bystanders listen to the same resolved shots as elsewhere. */
window.RC = window.RC || {};
RC.gangConflicts = (function () {
  'use strict';

  var layout, members = [], phase, elapsed, cooldown = 6;

  function reset() {
    if (layout) RC.crewEscape.stop();
    members.forEach(RC.gangs.removeMember);
    members = [];
    layout = null;
    cooldown = 6;
  }

  function finish() {
    reset();
    cooldown = 120 + Math.random() * 60;
  }

  function distance(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }

  function start(place) {
    layout = place;
    RC.crewEscape.activate(layout);
    phase = 'approach';
    elapsed = 0;
    var first = Math.random() < 0.5 ? 'herons' : 'foxes';
    RC.data.gangTerritories.crews.forEach(function (crew) {
      var lead = Math.floor(Math.random() * 2);
      layout[crew.id].forEach(function (lane, i) {
        var path = lane.approach, p = path[0], q = path[1];
        var yaw = Math.atan2(p.x - q.x, p.z - q.z);
        var m = RC.gangs.makeMember(crew, crew.looks[i + 2], p, yaw, true);
        m.lane = lane;
        m.crew = crew;
        m.path = path;
        m.index = 1;
        m.lead = i === lead;
        m.delay = crew.id === first ? 0 : 0.55;
        var length = 0;
        for (var j = 1; j < path.length; j++) length += distance(path[j - 1], path[j]);
        m.speed = Math.max(1.4, length / 7);
        members.push(m);
      });
    });
  }

  function alive(m) { return !m.root.userData.shotDown; }

  function withdraw() {
    RC.crewEscape.stop();
    phase = 'retreat';
    elapsed = 0;
    members.forEach(function (m) {
      m.path = m.lane.retreat;
      m.index = 0;
      m.speed = 3.9;
    });
  }

  function advance(m, dt) {
    var root = m.root, p = root.position;
    var goal = m.path[m.index], rival;
    // The two leaders cover their partners. A survivor takes over when
    // their leader is down. Break contact after each side has fired.
    if (!goal && phase !== 'retreat') {
      var others = members.filter(function (o) { return o.crew !== m.crew && alive(o); });
      rival = others.find(function (o) { return !o.lead; }) || others[0];
    }
    var face = goal || (rival && rival.root.position);
    var delta = 0;
    if (face) {
      delta = Math.atan2(p.x - face.x, p.z - face.z) - root.rotation.y;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      root.rotation.y += Math.max(-7 * dt, Math.min(7 * dt, delta));
    }
    if (goal && Math.abs(delta) < 0.65 && RC.crewCover.reachable(p, goal)) {
      var d = distance(p, goal), step = m.speed * dt;
      var t = Math.min(1, step / Math.max(0.001, d));
      p.x += (goal.x - p.x) * t;
      p.z += (goal.z - p.z) * t;
      p.y = RC.car.groundHeight(p.x, p.z);
      if (d <= step) m.index++;
    }
    m.weapon.restore();
    m.gait.step(dt, p.x, p.y, p.z, root.rotation.y, RC.car.groundHeight);
    var fire = rival && phase === 'engage' && elapsed >= m.delay &&
      Math.abs(delta) < 0.2 && !members.some(function (o) {
        return o.crew === m.crew && (o.fired || (!m.lead && o.lead && alive(o)));
      });
    var aim = fire ? rival.root.position.clone() : null;
    if (aim) aim.y += 1.15;
    m.weapon.update(dt, fire ? 'aim' : rival ? 'ready' : 'holster', aim);
    if (RC.crewFire.update(dt, root, m.weapon, fire ? rival.root : null, aim)) m.fired = true;
  }

  function update(dt) {
    var pos = RC.player.state.pos;
    if (RC.missions.busy() || RC.jobs.active || RC.homes.active || RC.player.down ||
        RC.arrest.active || RC.app.getState() !== 'play') {
      if (layout) finish();
      cooldown = Math.max(6, cooldown);
      return;
    }
    if (!layout) {
      cooldown -= dt;
      if (cooldown > 0 || RC.police.state.wanted) return;
      var place = RC.data.crewEncounters.find(function (entry) {
        return distance(pos, entry.boundary) < 78;
      });
      if (!place) return;
      start(place);
    }
    elapsed += dt;
    if (distance(pos, layout.boundary) > 130) { finish(); return; }
    members.forEach(function (m) {
      if (alive(m)) advance(m, dt);
      RC.gangs.updateShadow(m);
    });
    if (phase === 'approach') {
      if (members.every(function (m) { return !alive(m) || m.index === m.path.length; })) {
        phase = 'engage';
        elapsed = 0;
      } else if (elapsed > 15) finish();
    } else if (phase === 'engage') {
      if (elapsed > 4 || members.filter(function (m) { return m.fired; }).length >= 2) withdraw();
    } else if (elapsed > 15 || (elapsed > 6 && distance(pos, layout.boundary) > 45)) finish();
  }

  return { update: update, reset: reset };
})();
