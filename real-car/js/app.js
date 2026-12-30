/* Real Car — app: the state machine (menu/intro/play/busted/passed) and the
   glue between all parts. All of its DOM is created here, from JS.
   Menu camera: 45-degree lens on a 16 m orbit, aim raised so frame-edge
   verticals read upright (see the menu branch in update). */
window.RC = window.RC || {};
RC.app = (function () {
  'use strict';

  var state = 'menu';
  var save = null;
  var menuEl = null;
  var continueBtn = null;
  var passedEl = null;
  var passedTitleEl = null;
  var passedSubEl = null;
  var passedBtnEl = null;
  var passedGoesToMenu = true;   /* racing round screen; mission passes dismiss to free roam */
  var menuAngle = 0;
  var MENU_FOV = 45;       /* menu orbit lens; play keeps the camera's own fov */
  var menuFovSaved = 0;    /* play fov captured before the menu narrows it */
  var introActive = false;   /* intro.js is running; survives the pause detour */

  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text) e.textContent = text;
    return e;
  }

  function init() {
    save = RC.save.load();

    RC.core.init(document.body);
    if (RC.dealership && typeof RC.dealership.init === 'function') RC.dealership.init();
    RC.world.init(RC.core.scene);
    RC.car.init(RC.core.scene);
    var pose = RC.world.startPose();
    RC.car.reset(pose.pos, pose.heading);
    if (RC.player && typeof RC.player.init === 'function') RC.player.init();
    RC.camera.init();
    RC.traffic.init(RC.core.scene);
    RC.police.init(RC.core.scene);
    if (RC.emergency && typeof RC.emergency.init === 'function') RC.emergency.init();
    RC.missions.init(RC.core.scene);
    RC.hud.init();

    RC.audio.setMuted(!!save.muted);
    RC.hud.setMuted(!!save.muted);
    RC.camera.setMode(save.cameraMode);

    buildMenu();
    buildPassed();
    bindKeys();

    /* The muzzle flash lamp joins before the first rendered frame, so no
       runtime light-count change ever rebuilds shaders mid-session. */
    if (RC.weapons && typeof RC.weapons.preloadLamp === 'function') {
      RC.weapons.preloadLamp();
    }
    RC.core.start(update);
    setState('menu');
  }

  function buildMenu() {
    menuEl = el('div', 'overlay menu');
    menuEl.id = 'menu';
    var box = el('div', 'menu-box');
    box.appendChild(el('h1', 'title', 'Real Car'));

    var newBtn = el('button', 'big-btn', 'New game');
    newBtn.id = 'btn-new';
    newBtn.type = 'button';
    newBtn.addEventListener('click', function () {
      RC.audio.init();
      RC.audio.click();
      if (!RC.save.load().introSeen && RC.intro && typeof RC.intro.start === 'function') {
        /* Defer past this click: intro.js binds its advance listener on
           window during start(), and this same click is still bubbling
           up, so it would advance past card 1 before the player sees
           it. audio.init() above still unlocks sound on this gesture. */
        setTimeout(function () {
          startRound();
          setState('intro');
          introActive = true;
          RC.intro.start();
        }, 0);
      } else {
        startRound();
      }
    });
    box.appendChild(newBtn);

    continueBtn = el('button', 'big-btn', 'Continue');
    continueBtn.id = 'btn-continue';
    continueBtn.type = 'button';
    continueBtn.addEventListener('click', function () {
      RC.audio.init();
      RC.audio.click();
      startRound();
    });
    box.appendChild(continueBtn);

    menuEl.appendChild(box);
    document.body.appendChild(menuEl);
  }

  function buildPassed() {
    passedEl = el('div', 'overlay passed');
    passedEl.id = 'passed';
    var box = el('div', 'menu-box');
    passedTitleEl = el('h1', 'title', 'Round complete');
    box.appendChild(passedTitleEl);
    passedSubEl = el('p', 'subtitle', '');
    box.appendChild(passedSubEl);
    var backBtn = el('button', 'big-btn', 'Back to menu');
    backBtn.id = 'btn-menu';
    backBtn.type = 'button';
    backBtn.addEventListener('click', function () {
      RC.audio.click();
      setState(passedGoesToMenu ? 'menu' : 'play');
    });
    passedBtnEl = backBtn;
    box.appendChild(backBtn);
    passedEl.appendChild(box);
    document.body.appendChild(passedEl);
  }

  function refreshContinue() {
    if (continueBtn) {
      continueBtn.style.display = RC.save.hasProgress() ? 'block' : 'none';
    }
  }

  function setState(s) {
    if (introActive && s !== 'intro' && s !== 'pause' &&
        RC.intro && typeof RC.intro.stop === 'function') {
      introActive = false;
      RC.intro.stop();
    }
    if (state === 'busted' && s !== 'busted' && RC.hud.hideBusted) {
      RC.hud.hideBusted();
    }
    if (state === 'busted' && s !== 'busted' && RC.player &&
        typeof RC.player.init === 'function') {
      /* leaving busted (respawn): police.respawn has already moved the
         car to the respawn spot — put the player in the driver's seat
         there instead of leaving him on foot where he was arrested */
      RC.player.init();
    }
    state = s;
    /* the on-foot touch button follows the app state (it must not
       stick out behind the main menu) */
    if (RC.player && typeof RC.player.syncTouchButton === 'function') {
      RC.player.syncTouchButton();
    }
    if (RC.weapons && typeof RC.weapons.syncButton === 'function') {
      RC.weapons.syncButton();
    }
    var cam = RC.camera.camera;
    if (cam && s !== 'menu' && menuFovSaved && cam.fov !== menuFovSaved) {
      cam.fov = menuFovSaved;
      cam.updateProjectionMatrix();
    }
    if (menuEl) menuEl.style.display = s === 'menu' ? 'flex' : 'none';
    if (passedEl) passedEl.style.display = s === 'passed' ? 'flex' : 'none';
    RC.hud.show(s === 'play' || s === 'passed' || s === 'busted' || s === 'intro');
    if (s === 'busted' && RC.hud.showBusted) RC.hud.showBusted();
    if (s === 'menu') {
      RC.missions.stopRound();
      RC.audio.engine(0);
      refreshContinue();
    }
  }

  function startRound() {
    var pose = RC.world.startPose();
    RC.car.reset(pose.pos, pose.heading);
    if (RC.dealership && RC.dealership.clearStart) RC.dealership.clearStart();
    if (RC.player && typeof RC.player.init === 'function') RC.player.init();
    /* the join arms the pistol each round (equip is idempotent; ammo
       persists across rounds per weapons.js) */
    if (RC.weapons && typeof RC.weapons.equip === 'function') RC.weapons.equip();
    RC.traffic.reset();
    RC.police.reset();
    if (RC.pedestrians && typeof RC.pedestrians.reset === 'function') RC.pedestrians.reset();
    if (RC.emergency && typeof RC.emergency.reset === 'function') RC.emergency.reset();
    RC.missions.startRound();
    RC.camera.setMode(save.cameraMode);
    RC.camera.snap(RC.car.state);
    RC.hud.update(RC.car.state);
    setState('play');
  }

  function onRoundComplete() {
    save.roundsCompleted += 1;
    RC.save.save();
    RC.audio.engine(0);
    RC.audio.click();
    passedTitleEl.textContent = 'Round complete';
    passedSubEl.textContent = 'Rounds completed: ' + save.roundsCompleted;
    passedGoesToMenu = true;
    passedBtnEl.textContent = 'Back to menu';
    setState('passed');
  }

  /* Mission pass overlay: renders the given mission text in place of the
     racing round language. The old racing caller above keeps working
     unchanged; missions switch to this when they pass a quest. The quest
     module saves its own completion, so nothing is saved here. The
     dismissal button reads 'Continue' and returns to free roam (play),
     not the menu. */
  function showPassed(text) {
    passedTitleEl.textContent = 'Mission passed';
    passedSubEl.textContent = text;
    passedGoesToMenu = false;
    passedBtnEl.textContent = 'Continue';
    RC.audio.engine(0);
    setState('passed');
  }

  function toggleCamera() {
    /* on foot there is no cockpit to sit in — C does nothing and the
       chase camera stays (cockpit view exists only in a car) */
    var ps = RC.player && RC.player.state;
    if (ps && ps.mode === 'foot') return;
    var next = RC.camera.getMode() === 'chase' ? 'cockpit' : 'chase';
    RC.camera.setMode(next);
    save.cameraMode = next;
    RC.save.save();
    if (state === 'play' || state === 'passed') RC.camera.snap(RC.car.state);
  }

  function toggleMute() {
    var m = !RC.audio.isMuted();
    RC.audio.setMuted(m);
    save.muted = m;
    RC.save.save();
    RC.hud.setMuted(m);
  }

  function bindKeys() {
    window.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      if (e.code === 'KeyC' && (state === 'play' || state === 'passed')) {
        toggleCamera();
      }
      if (e.code === 'KeyM') toggleMute();
    });
  }

  function update(dt) {
    if (state === 'play') {
      var input = RC.core.input.state();
      var pstate = RC.player && RC.player.state;
      /* On foot the module moves the character and chases the camera
         itself (player.js header); driving, the shell drives RC.car and
         the chase camera. The car still gets a zero-input update on
         foot so traffic collisions and the ground query keep resolving
         around the parked car — it just never takes the walk input. */
      var onFoot = !!(pstate && pstate.mode === 'foot');
      /* dealership before the car: its display cars join the world group
         now, so car.js collects them as solid obstacles on this first
         update (the static list is built lazily, once) */
      if (RC.dealership && typeof RC.dealership.update === 'function') RC.dealership.update(dt);
      RC.car.update(dt, onFoot ? { steer: 0, throttle: 0, brake: 0 } : input);
      if (!onFoot) RC.camera.update(dt, RC.car.state);
      if (RC.player && typeof RC.player.update === 'function') RC.player.update(dt);
      RC.traffic.update(dt);
      if (RC.pedestrians && typeof RC.pedestrians.update === 'function') RC.pedestrians.update(dt);
      if (RC.emergency && typeof RC.emergency.update === 'function') RC.emergency.update(dt);
      if (RC.fire && typeof RC.fire.update === 'function') RC.fire.update(dt);
      RC.police.update(dt);
      if (RC.garage && typeof RC.garage.update === 'function') RC.garage.update(dt);
      /* weapons after police: its busted-fine watch must observe the
         transition into 'busted' on the catch frame itself */
      if (RC.weapons && typeof RC.weapons.update === 'function') RC.weapons.update(dt);
      RC.missions.update(dt, RC.car.state);
      RC.hud.update(RC.car.state);
      RC.audio.engine(RC.car.state.rpm);
    } else if (state === 'intro') {
      if (RC.intro && typeof RC.intro.update === 'function') RC.intro.update(dt);
    } else if (state === 'menu') {
      menuAngle += dt * 0.06;
      var cam = RC.camera.camera;
      if (cam) {
        /* Orbit the C22 junction with equal x/z radii, height 20 and
           lookY 3. The road stays central and the raised view leaves
           room for sky above the roofs. Lens stays 45 for upright
           frame-edge verticals. */
        var mid = RC.data.graph.nodes.C22;
        var cx = mid.x;
        var cz = mid.z;
        if (cam.fov !== MENU_FOV) {
          if (!menuFovSaved) menuFovSaved = cam.fov;
          cam.fov = MENU_FOV;
          cam.updateProjectionMatrix();
        }
        var lookY = 3;
        cam.position.set(
          cx + Math.cos(menuAngle + Math.PI) * 65,
          20,
          cz + Math.sin(menuAngle + Math.PI) * 65
        );
        cam.lookAt(cx, lookY, cz);
      }
      RC.traffic.update(dt);
      if (RC.pedestrians && typeof RC.pedestrians.update === 'function') RC.pedestrians.update(dt);
    } else if (state === 'passed' || state === 'busted') {
      RC.car.update(dt, { steer: 0, throttle: 0, brake: 0 });
      RC.camera.update(dt, RC.car.state);
      RC.traffic.update(dt);
      if (RC.pedestrians && typeof RC.pedestrians.update === 'function') RC.pedestrians.update(dt);
      RC.hud.update(RC.car.state);
    }
  }

  var api = {
    init: init,
    setState: setState,
    startRound: startRound,
    onRoundComplete: onRoundComplete,
    showPassed: showPassed,
    toggleCamera: toggleCamera,
    toggleMute: toggleMute,
    getState: function () {
      return state;
    }
  };

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  return api;
})();
