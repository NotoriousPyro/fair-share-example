/* Real Car — what a LAN game (session.js) shows: the friends walking about.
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
  var since = 0;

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

  function init() {
    var lan = RC.lan;
    RC.lanLobby.init(name);
    lan.on('motion', moved);
    lan.on('leave', remove);
    lan.on('end', function () { Object.keys(avatars).forEach(remove); });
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
  }

  return { init: init, update: update, avatar: function (id) { return avatars[id] || null; } };
})();
