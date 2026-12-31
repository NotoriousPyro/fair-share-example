/* Real Car — what a LAN game (session.js) shows: the friends walking about,
 * and the panel to host or join, reached from the pause menu and the main
 * menu.
 *
 * RC.lanWorld = { init(), update(dt), avatar(id) -> { root, mode } or null }
 *
 * Every player runs the own town; only where each one walks is shared. */
window.RC = window.RC || {};
RC.lanWorld = (function () {
  'use strict';

  var SEND = 0.05;             /* s between two reports of where he is */
  var LATE = 120;              /* ms he is shown behind, to glide between them */
  var COLOURS = { 1: '#2f6fd0', 2: '#d0452f', 3: '#2f9e55', 4: '#c9a11c' };   /* of the name tags */

  var avatars = {};            /* id -> what is drawn of a friend */
  var since = 0, panel = null, ui = {};

  function name(id) { return id === 1 ? 'Host' : 'Player ' + id; }

  function tag(id) {
    var c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    var g = c.getContext('2d');
    g.fillStyle = 'rgba(9,17,27,0.75)';
    g.fillRect(28, 8, 200, 48);
    g.fillStyle = COLOURS[id];
    g.fillRect(28, 8, 12, 48);
    g.fillStyle = '#ffffff';
    g.font = 'bold 32px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(name(id), 134, 33);
    var map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    var s = new THREE.Sprite(new THREE.SpriteMaterial({ map: map, transparent: true, depthWrite: false }));
    s.scale.set(1.1, 0.275, 1);
    return s;
  }

  /* the same figure, made the same way, as each sees of himself (player.js) */
  function figure() {
    var src = null;
    RC.models.characters.driver().traverse(function (o) { if (o.isMesh && !src) src = o; });
    var made = RC.models.characters.skin(src, 'driver');
    made.skinned.frustumCulled = false;
    made.skinned.castShadow = made.skinned.receiveShadow = true;
    made.pivot.position.y = -made.minY;
    var root = new THREE.Group();
    root.add(made.pivot);
    root.userData.size = made.size;
    root.scale.setScalar(1.68 / made.size.height);
    return { root: root, rig: made.rig };
  }

  function make(id) {
    var f = figure(), root = f.root, rig = f.rig;
    /* the camera looks past him, a bullet stops at him */
    root.userData.weaponTarget = 'person';
    var label = tag(id), shadow = RC.player.makeContactShadow(0.9);
    root.visible = label.visible = shadow.visible = false;
    RC.core.scene.add(root, label, shadow);
    return { root: root, gait: RC.gait.make(rig, root), label: label, shadow: shadow, trail: [], mode: 1 };
  }

  function remove(id) {
    var a = avatars[id];
    if (!a) return;
    delete avatars[id];
    RC.core.scene.remove(a.root);
    a.root.traverse(function (o) { if (o.isSkinnedMesh) o.skeleton.dispose(); });
    RC.core.scene.remove(a.label, a.shadow);
    a.label.material.map.dispose();
    a.label.material.dispose();
    a.shadow.geometry.dispose();
    a.shadow.material.dispose();
  }

  function moved(d, id) {
    var a = avatars[id] || (avatars[id] = make(id));
    d.at = performance.now();
    a.trail.push(d);
    if (a.trail.length > 20) a.trail.shift();
  }

  function show(a, dt) {
    var t = performance.now() - LATE, trail = a.trail;
    while (trail.length > 1 && trail[1].at <= t) trail.shift();
    var p = trail[0], q = trail[1] || p;
    var k = q === p ? 0 : Math.max(0, Math.min(1, (t - p.at) / (q.at - p.at)));
    var x = p.x + (q.x - p.x) * k, y = p.y + (q.y - p.y) * k, z = p.z + (q.z - p.z) * k;
    var h = p.h + Math.atan2(Math.sin(q.h - p.h), Math.cos(q.h - p.h)) * k;
    a.mode = q.m;
    a.root.visible = a.label.visible = a.shadow.visible = q.m === 1;
    a.root.position.set(x, y, z);
    a.root.rotation.y = h;
    a.label.position.set(x, y + 2.05, z);
    a.shadow.position.set(x, y + 0.015, z);
    if (a.gait) a.gait.step(dt, x, y, z, h, RC.car.groundHeight);
  }

  /* where he is, for the others */
  function report() {
    var ps = RC.player.state;
    if (!ps.pos) return;
    var foot = ps.mode === 'foot', body = foot && RC.player.body;
    var y = body ? body.figure.position.y + (RC.homes.height() || 0) : 0;
    var round = function (v) { return Math.round(v * 100) / 100; };
    RC.lan.motion({ x: round(ps.pos.x), y: round(y), z: round(ps.pos.z), h: round(ps.heading), m: foot ? 1 : 0 });
  }

  function update(dt) {
    if (!RC.lan.role) return;
    var state = RC.app.getState();
    since += dt;
    if (since >= SEND && state !== 'menu' && state !== 'intro') {
      since = 0;
      report();
    }
    for (var id in avatars) if (avatars[id].trail.length) show(avatars[id], dt);
  }

  /* A guest arrives on foot beside the host. */
  function arrive(d) {
    var ps = RC.player.state;
    if (ps.mode === 'driving') {
      RC.car.state.speed = 0;
      RC.player.exit();
    }
    /* behind him: beside him stands the car he got out of */
    var back = 1.3 * (RC.lan.id - 1);
    RC.player.place({ x: d.x + Math.sin(d.h) * back, z: d.z + Math.cos(d.h) * back }, d.h);
  }

  /* ---- the panel ---- */

  function element(tagName, className, text) {
    var e = document.createElement(tagName);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  }

  function button(id, text, look, run) {
    var b = element('button', 'big-btn' + (look ? ' ' + look : ''), text);
    b.id = id;
    b.type = 'button';
    b.addEventListener('click', function () {
      RC.audio.init();
      RC.audio.click();
      run(b);
    });
    return b;
  }

  function codeBox(id, placeholder, readOnly) {
    var t = element('textarea', 'lan-code');
    t.id = id;
    t.rows = 3;
    t.placeholder = placeholder;
    t.readOnly = readOnly;
    t.spellcheck = false;
    return t;
  }

  function copy(box, b) {
    box.select();
    function done() {
      b.textContent = 'Copied';
      setTimeout(function () { b.textContent = 'Copy code'; }, 1500);
    }
    function old() { if (document.execCommand('copy')) done(); }
    if (navigator.clipboard) navigator.clipboard.writeText(box.value).then(done, old);
    else old();
  }

  function say(text) {
    ui.status.textContent = text;
    /* a button further down must not answer out of sight */
    if (text) ui.status.scrollIntoView({ block: 'nearest' });
  }
  function fail(e) { say(e.message); }

  function players() {
    var n = RC.lan.peers.length;
    return n ? 'Connected: ' + RC.lan.peers.map(name).join(', ') + '. Close this and walk.' : '';
  }

  function refresh() {
    var role = RC.lan.role;
    ui.start.style.display = role || ui.want ? 'none' : '';
    ui.host.style.display = role === 'host' || ui.want === 'host' ? '' : 'none';
    ui.guest.style.display = role === 'guest' || (!role && ui.want === 'guest') ? '' : 'none';
    ui.leave.style.display = role ? '' : 'none';
    if (role === 'host') ui.invite.style.display = RC.lan.peers.length < 3 ? '' : 'none';
    var menu = document.getElementById('btn-lan');
    if (menu) menu.textContent = RC.lan.peers.length ? 'Friends (' + (RC.lan.peers.length + 1) + ' playing)' : 'Play with friends';
  }

  function makeInvite() {
    ui.want = 'host';
    say('Making an invite code\u2026');
    ui.offer.value = ui.reply.value = '';
    RC.lan.invite().then(function (code) {
      ui.offer.value = code;
      say('1. Send this code to one friend.  2. Paste the reply they send back.');
      refresh();
    }).catch(fail);
    refresh();
  }

  function build() {
    panel = element('div', 'overlay lan-overlay');
    panel.id = 'lan-panel';
    panel.style.display = 'none';
    var box = element('div', 'menu-box');
    box.appendChild(element('h1', 'title', 'Play with friends'));
    box.appendChild(element('p', 'help', 'Up to four players on the same Wi-Fi. No account, no server.'));
    /* what to do next, above the codes: on a small screen it stays in sight */
    ui.status = element('p', 'subtitle');
    ui.status.id = 'lan-status';
    box.appendChild(ui.status);

    ui.start = element('div', 'lan-part');
    ui.start.appendChild(button('btn-lan-host', 'Host: invite a friend', '', makeInvite));
    ui.start.appendChild(button('btn-lan-guest', 'Join with an invite code', 'secondary', function () {
      ui.want = 'guest';
      say('Paste the invite code your friend sent you.');
      refresh();
    }));

    ui.host = element('div', 'lan-part');
    ui.offer = codeBox('lan-offer', 'Your invite code', true);
    ui.reply = codeBox('lan-reply', 'Paste the reply code here', false);
    ui.invite = element('div', 'lan-part');
    ui.invite.appendChild(ui.offer);
    ui.invite.appendChild(button('btn-lan-copy', 'Copy code', 'secondary', function (b) { copy(ui.offer, b); }));
    ui.invite.appendChild(ui.reply);
    ui.invite.appendChild(button('btn-lan-accept', 'Connect', '', function () {
      say('Connecting\u2026');
      RC.lan.accept(ui.reply.value).catch(fail);
    }));
    ui.invite.appendChild(button('btn-lan-more', 'New invite code', 'secondary', makeInvite));
    ui.host.appendChild(ui.invite);

    ui.guest = element('div', 'lan-part');
    ui.invited = codeBox('lan-invite', 'Paste the invite code here', false);
    ui.answer = codeBox('lan-answer', 'Your reply code appears here', true);
    ui.guest.appendChild(ui.invited);
    ui.guest.appendChild(button('btn-lan-join', 'Make my reply code', '', function () {
      say('Making your reply\u2026');
      RC.lan.join(ui.invited.value).then(function (code) {
        ui.answer.value = code;
        say('Send this reply back to the host. You are in when they connect.');
        refresh();
      }).catch(fail);
    }));
    ui.guest.appendChild(ui.answer);
    ui.guest.appendChild(button('btn-lan-copy-reply', 'Copy code', 'secondary', function (b) { copy(ui.answer, b); }));

    ui.leave = button('btn-lan-leave', 'Leave the game', 'secondary', function () { RC.lan.leave(); });
    [ui.start, ui.host, ui.guest, ui.leave, button('btn-lan-close', 'Close', 'secondary', close)]
      .forEach(function (e) { box.appendChild(e); });
    panel.appendChild(box);
    document.body.appendChild(panel);
    /* typing and pasting are not driving, muting or pausing */
    panel.addEventListener('keydown', function (e) {
      e.stopPropagation();
      if (e.code === 'Escape') close();
    });
  }

  /* want: 'guest' to go straight to joining */
  function open(want) {
    if (!panel) build();
    ui.want = want === 'guest' ? 'guest' : null;
    refresh();
    say(ui.want ? 'Paste the invite code your friend sent you.' : players());
    panel.style.display = 'flex';
  }

  function close() {
    if (panel) panel.style.display = 'none';
  }

  function changed(text) {
    if (panel) {
      refresh();
      say(text);
    }
    if (RC.hud.flash) RC.hud.flash(text);
  }

  function init() {
    var lan = RC.lan;
    lan.on('motion', moved);
    lan.on('join', function (id) {
      if (lan.role === 'host' && ui.offer) ui.offer.value = ui.reply.value = '';
      changed(name(id) + ' joined. Close this and walk.');
    });
    lan.on('leave', function (id) {
      remove(id);
      changed(name(id) + ' left');
    });
    lan.on('welcome', function () {
      if (ui.invited) ui.invited.value = ui.answer.value = '';
      changed('You are in as ' + name(lan.id) + '. Close this and walk.');
    });
    lan.on('end', function (reason) {
      Object.keys(avatars).forEach(remove);
      ui.want = null;
      changed(reason);
    });
    /* the host tells a newcomer where to appear */
    lan.define('here', { valid: function (d) {
      return d && [d.x, d.z, d.h].every(function (v) { return typeof v === 'number' && Math.abs(v) <= 1500; }) ?
        { x: d.x, z: d.z, h: d.h } : null;
    } });
    lan.on('here', function (d, from) { if (lan.role === 'guest' && from === 1) arrive(d); });
    lan.on('join', function (newcomer) {
      var ps = RC.player.state;
      if (lan.role === 'host') lan.send('here', { x: ps.pos.x, z: ps.pos.z, h: ps.heading }, newcomer);
    });

    /* in the pause menu */
    var paused = document.querySelector('#pause-menu .menu-box');
    if (paused) {
      paused.insertBefore(button('btn-lan', 'Play with friends', 'secondary', open), paused.children[2]);
      document.getElementById('btn-resume').addEventListener('click', close);
    }
    /* and on the main menu: a friend joins without playing alone first */
    var menu = document.querySelector('#menu .menu-box');
    if (menu) {
      menu.appendChild(button('btn-lan-menu', 'Join a friend', 'secondary', function (b) {
        RC.app.whenBuilt(b, function () {
          RC.app.startRound();
          RC.hud.togglePause();
          open('guest');
        });
      }));
    }
  }

  return { init: init, update: update, avatar: function (id) { return avatars[id] || null; } };
})();
