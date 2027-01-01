/* Real Car — the host's arrest as the others in a LAN game see it. The
 * officer himself walks in their town rows (population.js); ten times a
 * second the host adds how he holds himself, how the player under arrest
 * does, and where the handcuffs are. A guest lays that over the walk.
 *
 * RC.lanArrest = { init(), update(dt), restore(avatar) }
 *
 * [officer's net id, player's bones or [], officer's bones, his pistol out,
 * cuffs or []]: a bone is a quaternion in thousandths, the cuffs a place in
 * centimetres and a quaternion. [] says it is over. */
window.RC = window.RC || {};
RC.lanArrest = (function () {
  'use strict';

  var PERIOD = 0.1;
  var PLAYER = ['spine', 'armL', 'armR', 'elbowL', 'elbowR', 'legL', 'legR', 'kneeL', 'kneeR'];
  var OFFICER = ['spine', 'armL', 'armR', 'elbowL', 'elbowR'];
  var elapsed = 0, told = false, heard = null, cuffs = null, suspect = null, officer = null;

  function host() { return RC.lan.role === 'host'; }

  /* ---- host ---- */

  function milli(list, v) {
    v.toArray().forEach(function (x) { list.push(Math.round(x * 1000)); });
  }

  function bones(rig, names) {
    var out = [];
    names.forEach(function (n) { milli(out, rig[n].quaternion); });
    return out;
  }

  function row() {
    var cop = RC.arrest.figure;
    if (!cop) return [];
    var player = RC.arrest.posing && RC.player.body, held = RC.arrest.cuffs, at = [];
    if (held) {
      at = held.position.toArray().map(function (x) { return Math.round(x * 100); });
      milli(at, held.quaternion);
    }
    return [RC.lanPopulation.netId(cop), player ? bones(player.rig, PLAYER) : [],
      bones(RC.arrest.rig, OFFICER), RC.arrest.armed ? 1 : 0, at];
  }

  /* ---- guest ---- */

  function numbers(a, n) {
    return Array.isArray(a) && (a.length === n || a.length === 0) &&
      a.every(function (v) { return Number.isInteger(v) && Math.abs(v) <= 1e6; });
  }

  function valid(d) {
    if (!Array.isArray(d)) return null;
    if (!d.length) return d;
    return d.length === 5 && Number.isSafeInteger(d[0]) && d[0] > 0 && numbers(d[1], PLAYER.length * 4) &&
      numbers(d[2], OFFICER.length * 4) && (d[3] === 0 || d[3] === 1) && numbers(d[4], 7) ? d : null;
  }

  /* one figure's bones eased towards what was last heard; `base` is what the
     walk had them at */
  function lay(held, rig, names, list, k) {
    var to = new THREE.Quaternion();
    held.base = [];
    names.forEach(function (n, i) {
      to.fromArray(list, i * 4);
      to.set(to.x / 1000, to.y / 1000, to.z / 1000, to.w / 1000).normalize();
      held.base.push(rig[n].quaternion.clone());
      var q = held.now[i] || (held.now[i] = to.clone());
      rig[n].quaternion.copy(q.slerp(to, k));
    });
  }

  function unlay(held, rig, names) {
    if (!held || !held.base) return;
    names.forEach(function (n, i) { rig[n].quaternion.copy(held.base[i]); });
    held.base = null;
  }

  /* back to the walk, before it (or a fall) moves him again */
  function restore(a) {
    if (suspect && suspect.avatar === a) unlay(suspect, a.rig, PLAYER);
  }

  function showSuspect(list, k) {
    var a = list.length && RC.lanWorld.avatar(1);
    if (!a || !a.root.visible || a.fall || a.in) {
      if (suspect) restore(suspect.avatar);
      suspect = null;
      return;
    }
    if (!suspect || suspect.avatar !== a) suspect = { avatar: a, now: [], base: null };
    restore(a);
    RC.lanArms.restore(a);       /* his hands are empty */
    lay(suspect, a.rig, PLAYER, list, k);
  }

  function showOfficer(d, k) {
    var w = d && RC.pedestrians.walking().filter(function (o) { return o.net === d[0]; })[0];
    if (officer && officer.walker !== w) {
      if (officer.pistol) officer.pistol.visible = false;
      officer = null;
    }
    if (!w || !w.rig || w.root.userData.shotDown) return;
    if (!officer) officer = { walker: w, now: [], base: null, pistol: null };
    unlay(officer, w.rig, OFFICER);
    lay(officer, w.rig, OFFICER, d[2], k);
    if (d[3] && !officer.pistol) {
      var p = officer.pistol = RC.models.pistol(null, true, true);
      p.rotation.x = -Math.PI / 2;
      p.position.copy(w.rig.palmR).add(new THREE.Vector3(0, 0.015, -0.075));
      w.rig.armR.add(p);
      p.userData.flash.visible = false;
    }
    if (officer.pistol) officer.pistol.visible = !!d[3];
  }

  function showCuffs(at) {
    if (!at || !at.length) {
      if (cuffs) cuffs.visible = false;
      return;
    }
    if (!cuffs) {
      cuffs = RC.models.handcuffs();
      cuffs.scale.setScalar(1.2);
      RC.core.scene.add(cuffs);
    }
    cuffs.visible = true;
    cuffs.position.set(at[0] / 100, at[1] / 100, at[2] / 100);
    cuffs.quaternion.set(at[3] / 1000, at[4] / 1000, at[5] / 1000, at[6] / 1000).normalize();
  }

  /* ---- both ---- */

  function update(dt) {
    if (!RC.lan.id) return;
    if (host()) {
      elapsed += dt;
      if (elapsed < PERIOD || !RC.lan.peers.length) return;
      elapsed = 0;
      /* taken: he stays as the officer left him until the host starts over */
      if (RC.app.getState() === 'busted') return;
      var d = row();
      if (!d.length && !told) return;
      told = !!d.length;
      RC.lan.send('arrest', d);
      return;
    }
    var k = Math.min(1, dt * 15);
    showSuspect(heard ? heard[1] : [], k);
    showOfficer(heard, k);
    showCuffs(heard && heard[4]);
  }

  function clear() {
    heard = suspect = officer = null;
    told = false;
    showCuffs(null);
  }

  function init() {
    var lan = RC.lan;
    lan.define('arrest', { valid: valid });
    lan.on('arrest', function (d, from) {
      if (!host() && from === 1) heard = d.length ? d : null;
    });
    lan.on('end', clear);
    lan.on('welcome', clear);
  }

  return { init: init, update: update, restore: restore };
})();
