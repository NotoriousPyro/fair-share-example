/* Real Car — js/drive-by.js: shooting from the wheel. Holding the right
 * button brings the view to the driver's window with a pistol or compact
 * SMG in the left hand; the left button then fires through js/weapons.js
 * while the keys go on driving. Q changes between the two he owns.
 *
 * The aim is a direction in the world, so it stays put as the car turns.
 * The shoulder view is laid over whatever js/camera.js draws and taken off
 * again before it next works, so letting go eases back to that view. The
 * driver's window rolls down with the aim (js/models/vehicle-glass.js) and
 * shuts as it ends.
 *
 * RC.driveBy = {
 *   active                 the button is held and he may shoot
 *   blend                  0 the usual view .. 1 at the window
 *   weapon()               'pistol', 'smg' or null
 *   kick()                 a round was fired: the barrel jumps
 *   recoil                 rad it is still up, for whoever poses the gun
 *   aim()                  unit vector, or null when not aiming
 *   hand()                 where the gun hand goes (world), or null; kept
 *                          while the view eases back, so the arm retracts
 *   pose()                 { blend, turn, recoil } for the seated pose, or
 *                          null when the view is fully back
 *   gun()                  the gun in that hand, or null
 *   muzzle(v)              the barrel's mouth (world), or null
 *   shot()                 { weapon, from, window, aim, car } or null
 * } */
window.RC = window.RC || {};
RC.driveBy = (function () {
  'use strict';

  var TURN = 0.0026, TILT = 0.0024, LOW = -0.6, HIGH = 0.5;
  var EASE = 0.2;                  /* s to the window and back */
  /* rad the barrel jumps per round; a burst climbs no further than MOST */
  var KICK = { pistol: 0.3, smg: 0.09 }, MOST = 0.4;
  var FLAME = { pistol: 0.34, smg: 0.28 };  /* m across */
  var SETTLE = 0.1;                /* s in which a third of it is left */
  var SHOVE = 0.2;                 /* m back along the barrel per rad */
  var REACH = 0.26;                /* m the hand is out past the window */
  var WALL_ROOM = 0.15;            /* of the way to the eye, kept off a wall */
  var OVER_ROOF = 0.8;             /* m above the window that clears the roof */

  var held = false, active = false, blend = 0, yaw = 0, pitch = 0;
  var chosen = 'pistol', guns = {}, gun = null, reticle = null;
  var base = null, laid = false;   /* the camera as camera.js left it */
  var spot = null, window_ = null;
  var recoil = 0, unseen = false;  /* a kick not drawn yet */
  var glassCar = null;             /* the car whose window is rolled down */

  function usable() {
    var w = RC.weapons, list = [];
    if (!w || !w.state.equipped) return list;
    if (!w.state.dropped) list.push('pistol');
    if (w.carried('smg')) list.push('smg');
    return list;
  }

  function weapon() {
    var list = usable();
    return list.indexOf(chosen) >= 0 ? chosen : list[0] || null;
  }

  function carMesh() {
    var car = RC.player.state.car;
    if (!car || car.kind === 'motorbike') return null;
    return car.kind === 'own' ? RC.car.exposedCabin() : car.mesh;
  }

  function may() {
    var ps = RC.player && RC.player.state;
    return !!ps && ps.mode === 'driving' && RC.app.getState() === 'play' && !RC.player.down &&
      !(RC.flight && RC.flight.active()) && !(RC.arrest && RC.arrest.active) &&
      !!RC.weapons && RC.weapons.canAct() && !!weapon() && !!carMesh();
  }

  function direction() {
    var c = Math.cos(pitch);
    return new THREE.Vector3(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
  }

  function prop(id) {
    if (guns[id]) return guns[id];
    var g;
    if (id === 'smg') {
      g = RC.models.extraWeapons.make('smg');
      g.userData.grip = g.userData.grips.right;
    } else {
      g = RC.models.pistol(null, true, true);
      g.userData.grip = new THREE.Vector3(0, -0.06, 0.01);
    }
    /* a flame to be seen over his shoulder in daylight: a white core fading
       out, and not additive, which is lost against a bright sky */
    var flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: RC.weapons.flashTexture(),
      transparent: true, depthWrite: false, toneMapped: false, fog: false }));
    flash.scale.setScalar(FLAME[id]);
    flash.visible = false;
    g.updateMatrixWorld(true);
    g.userData.muzzle.getWorldPosition(flash.position);
    flash.position.z -= FLAME[id] / 5;
    g.add(flash);
    g.userData.flash = flash;
    g.traverse(function (o) { o.userData.weaponEffect = true; });
    g.userData.ownPlayer = true;
    RC.core.scene.add(g);
    return (guns[id] = g);
  }

  function cross(on) {
    if (!reticle) {
      if (!on) return;
      reticle = document.createElement('div');
      reticle.id = 'drive-by-reticle';
      reticle.setAttribute('aria-hidden', 'true');
      reticle.style.cssText = 'position:fixed;left:50%;top:50%;width:18px;height:18px;margin:-11px;' +
        'border:2px solid rgba(255,255,255,.9);border-radius:50%;pointer-events:none;z-index:5;' +
        'box-shadow:0 0 3px #000,inset 0 0 3px #000';
      document.body.appendChild(reticle);
    }
    reticle.style.display = on ? 'block' : 'none';
  }

  /* the gun with its grip in the hand, thrown back and up by the kick */
  function place(dir) {
    spot = window_.clone().addScaledVector(dir, REACH - recoil * SHOVE);
    spot.y += 0.02;
    gun.quaternion.setFromRotationMatrix(new THREE.Matrix4()
      .lookAt(spot, spot.clone().add(dir), new THREE.Vector3(0, 1, 0)));
    gun.rotateX(recoil);
    gun.position.copy(spot).sub(gun.userData.grip.clone().applyQuaternion(gun.quaternion));
    gun.updateMatrixWorld(true);
  }

  /* a live round has left the gun (js/weapons.js); it shows at once */
  function kick() {
    if (!active || !gun) return;
    recoil = Math.min(MOST, recoil + KICK[weapon()]);
    unseen = true;
    place(direction());
  }

  /* after camera.js has placed its view: the gun, then the view laid over it */
  function update(dt, camera) {
    recoil = unseen ? recoil : recoil * Math.exp(-dt / SETTLE);
    unseen = false;
    var allowed = may();
    if (!allowed) held = false;      /* a new press is needed after a menu */
    var on = held && allowed, mesh = allowed ? carMesh() : null;
    var body = mesh && (on || blend > 0) && RC.player.body;
    var points = body && RC.models.driveByArm.points(mesh, body.rig);
    if (on && !points) on = false;
    if (on && !active) {
      var d = camera.getWorldDirection(new THREE.Vector3());
      yaw = Math.atan2(-d.x, -d.z);
      pitch = Math.max(LOW, Math.min(HIGH, Math.asin(d.y) + 0.12));
    }
    active = on;
    blend = Math.max(0, Math.min(1, blend + (on ? dt : -dt) / EASE));
    /* the driver's window rolls down with the aim and shuts with it; the
       car he left shuts at once, and a cracked pane stays put (the roll
       itself refuses those) */
    var vg = RC.models.vehicleGlass;
    if (vg && vg.roll) {
      if (mesh && mesh !== glassCar) {
        if (glassCar) vg.roll(glassCar, -1, 0);
        glassCar = mesh;
      }
      if (glassCar) vg.roll(glassCar, -1, blend);
    }
    cross(active);
    if (gun) gun.visible = false;
    var kept = spot;                 /* where the gun hand was, for the retract */
    gun = spot = window_ = null;
    if (!points) blend = 0;
    if (!blend) return;

    var dir = direction();
    var flat = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    var side = new THREE.Vector3(-flat.z, 0, flat.x);         /* right of the aim */
    window_ = points.window;
    if (active) {
      gun = prop(weapon());
      gun.visible = true;
      place(dir);
    } else {
      spot = kept;       /* the hand eases back from where the gun was */
    }
    /* across the car, to his right, the view has to clear the roof */
    var h = RC.car.state.heading;
    var across = Math.max(0, dir.x * Math.cos(h) - dir.z * Math.sin(h));
    /* over his own shoulder: the upper arm stays in frame, connected to the
       hand on the gun out of the window, instead of entering from off screen */
    var shoulder = points.shoulder || window_;
    var eye = shoulder.clone().addScaledVector(dir, -0.5).addScaledVector(side, 0.16);
    eye.y += 0.10 + 0.6 * across;
    /* a wall beside him: in towards the window, and up over the roof */
    var free = RC.camera.freeShare(window_, eye, mesh, dt);
    if (free < 1) {
      var share = Math.max(0, free - WALL_ROOM);
      eye.x = window_.x + (eye.x - window_.x) * share;
      eye.z = window_.z + (eye.z - window_.z) * share;
      eye.y += (1 - share) * Math.max(0, OVER_ROOF - (eye.y - window_.y));
    }
    var look = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4()
      .lookAt(eye, eye.clone().add(dir), new THREE.Vector3(0, 1, 0)));
    var k = blend * blend * (3 - 2 * blend);
    camera.position.lerp(eye, k);
    camera.quaternion.slerp(look, k);
    camera.updateMatrixWorld();
  }

  function wrap() {
    var orig = RC.camera.update;
    RC.camera.update = function (dt, state) {
      var camera = RC.camera.camera;
      if (laid) {
        camera.position.copy(base.position);
        camera.quaternion.copy(base.quaternion);
        laid = false;
      }
      orig.call(RC.camera, dt, state);
      if (!base) base = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
      base.position.copy(camera.position);
      base.quaternion.copy(camera.quaternion);
      update(dt, camera);
      laid = blend > 0;
    };
  }

  function clear() {
    held = active = false;
    recoil = 0;
    cross(false);
    if (gun) gun.visible = false;
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    ['pointerdown', 'pointermove', 'pointerup'].forEach(function (type) {
      window.addEventListener(type, function (e) {
        if (e.pointerType !== 'mouse') return;
        if (e.button === 2) {
          held = !!(e.buttons & 2) && may() && e.target === RC.core.renderer.domElement;
        } else if (!(e.buttons & 2)) held = false;
        if (type !== 'pointermove' || !active) return;
        yaw -= (e.movementX || 0) * TURN;
        pitch = Math.max(LOW, Math.min(HIGH, pitch - (e.movementY || 0) * TILT));
      }, true);
    });
    window.addEventListener('pointercancel', clear, true);
    window.addEventListener('blur', clear);
    window.addEventListener('keydown', function (e) {
      if (e.code !== 'KeyQ' || e.repeat || e.ctrlKey || e.altKey || e.metaKey ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(e.target && e.target.tagName) || !may()) return;
      var list = usable();
      chosen = list[(list.indexOf(weapon()) + 1) % list.length];
      if (RC.hud) RC.hud.flash(chosen === 'smg' ? 'SMG' : 'Pistol');
    });
  }

  /* the aim off the car's nose, wrapped to one turn: the shoulder follows */
  function offNose() {
    var h = RC.car && RC.car.state ? RC.car.state.heading || 0 : 0;
    var t = yaw - h;
    while (t > Math.PI) t -= 2 * Math.PI;
    while (t < -Math.PI) t += 2 * Math.PI;
    return t;
  }

  var api = {
    get active() { return active; },
    get blend() { return blend; },
    get recoil() { return recoil; },
    kick: kick,
    weapon: weapon,
    aim: function () { return active ? direction() : null; },
    hand: function () { return (active || blend > 0) && spot ? spot : null; },
    /* what the seated pose needs while the view is at the window or easing
       back from it: how far in, how far the aim is off the nose, the kick */
    pose: function () {
      return active || blend > 0 ?
        { blend: blend, turn: offNose(), recoil: recoil } : null;
    },
    gun: function () { return active ? gun : null; },
    muzzle: function (v) {
      return active && gun ? gun.userData.muzzle.getWorldPosition(v || new THREE.Vector3()) : null;
    },
    shot: function () {
      if (!active || !gun) return null;
      return { weapon: weapon(), from: api.muzzle(), window: window_.clone(), aim: direction(),
        car: RC.player.state.car.kind === 'own' ? RC.car.mesh : RC.player.state.car.mesh };
    }
  };
  if (RC.camera && RC.camera.update) wrap();
  return api;
})();
