/* Real Car — js/intro.js: the intro sequence player (cards 1-4).
 *
 * RC.intro = { start(), stop(), update(dt) } — exact signature the app
 * state machine hooks at the join (app.js New-game -> start() when the
 * intro has not been seen; app update loop -> update(dt) while in the
 * intro state; stop() if the intro is aborted).
 *
 * Card flow (mission-texts.md "Intro cards", data in
 * RC.data.introScenes + RC.data.missions.intro.cards):
 *   card 1  yard vignette, birds + ball bounces, advance on input
 *   card 2  same yard, distant off-screen pops only, advance on input
 *   card 3  cockpit interior vignette with dadSeated in the passenger
 *           seat, advance on input
 *   card 4  handoff: HUD objective "Drive Dad to the hospital" from
 *           RC.data.missions and control passes to the player via
 *           RC.app.setState('play'); the hospital arrival trigger and
 *           card 5 belong to the missions module, not this file.
 * Cards 1-3 advance on input only (click, tap, Space, Enter);
 * durationMs is 0 on every card, so no card ever auto-advances on a
 * timer. A skip control jumps straight to the card-4 handoff.
 *
 * Rendering: cards 1-3 are ISOLATED vignettes. start() hides every
 * non-light child of the core scene (the live world, car, traffic,
 * markers) and swaps RC.camera.camera for a vignette camera built from
 * the card's data camera, so the existing core render loop draws the
 * vignette; the vignette group and its own ground plane are added to
 * the same scene, so nothing is ever coplanar with the live world.
 * stop() and the card-4 handoff restore every hidden child and the
 * original camera. The vignette camera aspect follows window resizes
 * through RC.core.onResize.
 *
 * Sounds (js/sounds/ambience.js, registered on RC.synth): card 1 plays
 * RC.synth.birds() plus RC.synth.bounce() on entry and a softening
 * bounce every ~2.2 s while the card shows; card 2 plays
 * RC.synth.pops() (distant, off-screen). All sound calls are guarded
 * and stay silent until the audio context is unlocked by a gesture.
 * Content rules: the crossfire stays off-screen and implied (pops +
 * text only); no shooter, weapon, wound or gore geometry is built or
 * referenced.
 *
 * Save timing: this file never calls RC.save.markIntroSeen — that
 * fires with the mission-passed save at hospital arrival (missions
 * module wiring). Skip and handoff only switch state.
 *
 * Conventions: classic script, self-registers on window.RC, THREE and
 * DOM touched only inside function bodies, file:// safe, no external
 * assets. push ONLY this file; the join adds its <script> tag and the
 * app.js hook.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};

  var active = false;
  var cardIndex = 0;          /* 0..2 = vignette cards 1..3 */
  var scene = null;
  var vigGroup = null;
  var vigCamera = null;
  var savedCamera = null;
  var hidden = [];            /* [{ obj, visible }] restored on cleanup */
  var cardEl = null;
  var skipEl = null;
  var bounceTimer = 0;
  var bounceEnergy = 1;
  var resizeHooked = false;
  var listeners = [];

  function listen(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    listeners.push([target, type, fn, opts]);
  }

  function unlistenAll() {
    for (var i = 0; i < listeners.length; i++) {
      var l = listeners[i];
      l[0].removeEventListener(l[1], l[2], l[3]);
    }
    listeners = [];
  }

  /* Resolve a data textRef like 'RC.data.missions.intro.cards[0]'. */
  function resolveRef(path) {
    if (typeof path !== 'string') return null;
    var parts = path.split('.');
    var obj = root;
    for (var i = 0; i < parts.length; i++) {
      var m = parts[i].match(/^([^\[\]]+)(?:\[(\d+)\])?$/);
      if (!m) return null;
      obj = obj[m[1]];
      if (obj === undefined || obj === null) return null;
      if (m[2] !== undefined) {
        obj = obj[Number(m[2])];
        if (obj === undefined || obj === null) return null;
      }
    }
    return obj;
  }

  function cardData(i) {
    var scenes = RC.data && RC.data.introScenes;
    return scenes && scenes[i] ? scenes[i] : null;
  }

  function cardText(i) {
    var d = cardData(i);
    var ref = d && resolveRef(d.textRef);
    if (ref && typeof ref.text === 'string') return { title: ref.title || '', text: ref.text };
    var cards = RC.data && RC.data.missions && RC.data.missions.intro &&
      RC.data.missions.intro.cards;
    var c = cards && cards[i];
    return c ? { title: c.title || '', text: c.text || '' } : { title: '', text: '' };
  }

  function synthCall(name, args) {
    var s = RC.synth;
    if (s && typeof s[name] === 'function') {
      try { return s[name].apply(null, args || []); } catch (e) { return null; }
    }
    return null;
  }

  function unlockAudio() {
    if (RC.audio && typeof RC.audio.init === 'function') {
      try { RC.audio.init(); } catch (e) {}
    }
  }

  function makeEl(tag, id, css, text) {
    var e = document.createElement(tag);
    if (id) e.id = id;
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }

  function disposeGroup(g) {
    if (!g) return;
    g.traverse(function (o) {
      if (o.geometry && o.geometry.dispose) o.geometry.dispose();
      if (o.material) {
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(function (m) { if (m && m.dispose) m.dispose(); });
      }
    });
    if (g.parent) g.parent.remove(g);
  }

  function buildProp(p) {
    var parts = String(p.model).split('.');
    var coll = RC.models && RC.models[parts[0]];
    var fn = coll && coll[parts[1]];
    if (typeof fn !== 'function') return null;
    var obj = p.variant !== undefined ? fn(p.variant) : fn();
    if (!obj) return null;
    obj.position.set(p.x, 0, p.z);
    obj.rotation.y = p.rotationY || 0;
    return obj;
  }

  function showCard(i) {
    var d = cardData(i);
    if (!d || !scene) return;
    disposeGroup(vigGroup);
    vigGroup = new THREE.Group();
    vigGroup.name = 'intro-vignette';

    /* own ground plane under the vignette (the live world is hidden,
       so this is never coplanar with it) */
    var t = d.camera.target;
    var groundCss = i === 2 ? 0x3a3a3e : 0x6a8a5a;
    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: groundCss, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(t.x, 0, t.z);
    ground.receiveShadow = true;
    vigGroup.add(ground);

    var props = (d.props || []).slice();
    /* card 3: dadSeated in the passenger seat at the cockpit origin
       (cockpit shared-origin convention); added here because the data
       file may not list him yet — skipped when already listed */
    if (i === 2 && RC.models && RC.models.characters &&
        typeof RC.models.characters.dadSeated === 'function') {
      var hasDad = props.some(function (p) {
        return String(p.model).indexOf('characters.dadSeated') === 0;
      });
      if (!hasDad) {
        props.push({ model: 'characters.dadSeated', x: -497, z: -150, rotationY: 0 });
      }
    }
    for (var k = 0; k < props.length; k++) {
      var obj = buildProp(props[k]);
      if (obj) vigGroup.add(obj);
    }
    scene.add(vigGroup);

    /* vignette camera from the data */
    vigCamera.position.set(d.camera.pos.x, d.camera.pos.y, d.camera.pos.z);
    vigCamera.lookAt(d.camera.target.x, d.camera.target.y, d.camera.target.z);

    /* text overlay */
    var txt = cardText(i);
    cardEl.setAttribute('data-card', String(i + 1));
    cardEl.innerHTML = '';
    var title = makeEl('div', null,
      'font:bold 20px sans-serif;margin-bottom:6px', txt.title);
    var body = makeEl('div', null, 'font:15px sans-serif;line-height:1.45', txt.text);
    var hint = makeEl('div', null,
      'font:italic 12px sans-serif;opacity:0.75;margin-top:10px',
      'Click, tap, Space or Enter to continue');
    cardEl.appendChild(title);
    cardEl.appendChild(body);
    cardEl.appendChild(hint);
    cardEl.style.display = 'block';

    /* sounds */
    bounceTimer = 0;
    bounceEnergy = 1;
    if (i === 0) {
      synthCall('birds');
      synthCall('bounce', [1]);
      bounceTimer = 2.2;
    } else if (i === 1) {
      synthCall('pops');
    }
  }

  function onAdvanceInput(e) {
    if (!active) return;
    if (e && e.type === 'keydown') {
      if (e.code !== 'Space' && e.code !== 'Enter' && e.key !== ' ' && e.key !== 'Enter') return;
      if (e.preventDefault) e.preventDefault();
    }
    unlockAudio();
    advance();
  }

  function advance() {
    if (!active) return;
    cardIndex++;
    if (cardIndex <= 2) {
      showCard(cardIndex);
    } else {
      handoff();
    }
  }

  /* Card 4: HUD objective from the mission data, control to the player. */
  function handoff() {
    var txt = cardText(3);
    cleanup();
    if (RC.hud) {
      if (typeof RC.hud.show === 'function') RC.hud.show(true);
      if (typeof RC.hud.setObjective === 'function') RC.hud.setObjective(txt.text);
    }
    if (RC.app && typeof RC.app.setState === 'function') {
      try { RC.app.setState('play'); } catch (e) {}
    }
  }

  function onSkipClick(e) {
    if (e && e.stopPropagation) e.stopPropagation();
    if (!active) return;
    unlockAudio();
    handoff();
  }

  function cleanup() {
    active = false;
    unlistenAll();
    if (cardEl && cardEl.parentNode) cardEl.parentNode.removeChild(cardEl);
    if (skipEl && skipEl.parentNode) skipEl.parentNode.removeChild(skipEl);
    cardEl = null;
    skipEl = null;
    disposeGroup(vigGroup);
    vigGroup = null;
    for (var i = 0; i < hidden.length; i++) {
      hidden[i].obj.visible = hidden[i].visible;
    }
    hidden = [];
    if (RC.camera && savedCamera) RC.camera.camera = savedCamera;
    savedCamera = null;
    vigCamera = null;
    scene = null;
  }

  function start() {
    if (active) return;
    if (!RC.core || !RC.core.scene || typeof THREE === 'undefined') return;
    if (typeof document === 'undefined') return;
    active = true;
    cardIndex = 0;
    scene = RC.core.scene;

    /* app state: leave the menu so its orbit camera stops moving */
    if (RC.app && typeof RC.app.getState === 'function' &&
        typeof RC.app.setState === 'function' && RC.app.getState() === 'menu') {
      try { RC.app.setState('intro'); } catch (e) {}
    }

    /* hide every non-light scene child (live world, car, traffic...) */
    hidden = [];
    var kids = scene.children.slice();
    for (var i = 0; i < kids.length; i++) {
      var c = kids[i];
      if (c.isLight) continue;
      hidden.push({ obj: c, visible: c.visible });
      c.visible = false;
    }

    /* vignette camera swapped into the core render loop */
    var renderer = RC.core.renderer;
    var w = renderer && renderer.domElement ? renderer.domElement.clientWidth : root.innerWidth;
    var h = renderer && renderer.domElement ? renderer.domElement.clientHeight : root.innerHeight;
    vigCamera = new THREE.PerspectiveCamera(62, (w || 1) / (h || 1), 0.1, 700);
    savedCamera = RC.camera ? RC.camera.camera : null;
    if (RC.camera) RC.camera.camera = vigCamera;
    if (!resizeHooked && RC.core && typeof RC.core.onResize === 'function') {
      resizeHooked = true;
      RC.core.onResize(function () {
        if (!vigCamera) return;
        var r = RC.core.renderer;
        var cw = r && r.domElement ? r.domElement.clientWidth : root.innerWidth;
        var ch = r && r.domElement ? r.domElement.clientHeight : root.innerHeight;
        vigCamera.aspect = (cw || 1) / (ch || 1);
        vigCamera.updateProjectionMatrix();
      });
    }

    /* DOM: card overlay + skip control */
    cardEl = makeEl('div', 'intro-card',
      'position:fixed;left:50%;bottom:8%;transform:translateX(-50%);' +
      'max-width:82%;background:rgba(10,12,16,0.72);color:#f2f2ee;' +
      'padding:14px 20px;border-radius:10px;text-align:center;z-index:40;' +
      'display:none;pointer-events:none');
    skipEl = makeEl('button', 'intro-skip',
      'position:fixed;top:14px;right:14px;z-index:60;padding:8px 14px;' +
      'font:14px sans-serif;background:rgba(10,12,16,0.72);color:#f2f2ee;' +
      'border:1px solid rgba(242,242,238,0.4);border-radius:8px;cursor:pointer',
      'Skip intro');
    skipEl.type = 'button';
    document.body.appendChild(cardEl);
    document.body.appendChild(skipEl);

    listen(root, 'click', onAdvanceInput);
    listen(root, 'keydown', onAdvanceInput);
    listen(skipEl, 'click', onSkipClick);

    if (RC.hud && typeof RC.hud.show === 'function') RC.hud.show(false);
    if (RC.synth && typeof RC.synth.unlockOnGesture === 'function') {
      try { RC.synth.unlockOnGesture(); } catch (e) {}
    }

    showCard(0);
  }

  function stop() {
    if (!active && !vigGroup && !cardEl) return;
    cleanup();
  }

  function update(dt) {
    if (!active) return;
    /* card 1: softening ball bounces while the yard card shows */
    if (cardIndex === 0) {
      bounceTimer -= dt;
      if (bounceTimer <= 0) {
        bounceEnergy = Math.max(0.35, bounceEnergy - 0.15);
        synthCall('bounce', [bounceEnergy]);
        bounceTimer = 2.2;
      }
    }
  }

  RC.intro = {
    start: start,
    stop: stop,
    update: update
  };
})();
