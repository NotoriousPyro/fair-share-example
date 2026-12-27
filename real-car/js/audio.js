/* Real Car — audio: the RC.audio interface (plan.md) backed by the
 * synthesized WebAudio module RC.synth (js/sounds/synth.js). No external
 * audio files; everything is oscillators and generated noise.
 *
 * Interface (kept from the skeleton): RC.audio = { init(), engine(rpm),
 * siren(type), crash(), click(), setMuted(bool), isMuted() }.
 *
 * init() binds a one-time autoplay unlock: on the first pointer/key
 * gesture the AudioContext is created here and handed to RC.synth via
 * attach(), resumed, and the engine voice starts. synth's own
 * unlockOnGesture helper is retired (see the note at the bottom of this
 * file): its permanent window listener played a UI click on every
 * auto-repeat keydown whose target was a button, so holding a steering
 * key after using a HUD button clicked constantly. Calling init() again
 * after the unlock (later button taps) starts anything pending
 * immediately. Before the first gesture every function is a silent
 * no-op.
 *
 * engine(rpm): rpm > 0 keeps the engine voice running with pitch and
 * loudness rising with rpm (synth setRpm maps 800..6000 rpm to its
 * 0..1 range; the car idles at 700 and redlines near 6500, both
 * clamped into range). rpm <= 0 fades the engine out (menu / round end).
 * siren(type): 'police' | 'ambulance' | 'fire' starts one ambient siren
 * voice (a repeated call with the same type is a no-op; a different type
 * replaces it); siren() with no argument stops it. The voice is started
 * at full level via setPosition(0, 0), which also triggers the synth's
 * lazy graph build; traffic can re-position it through RC.synth directly.
 * A siren requested before the first gesture is remembered and started
 * on unlock. crash(intensity?) and click() forward to the synth.
 * setMuted ramps the synth master; the flag is remembered so a context
 * created later starts muted.
 *
 * Classic script, self-registers on window.RC, touches WebAudio only
 * inside function bodies (through RC.synth).
 */
window.RC = window.RC || {};
RC.audio = (function () {
  'use strict';

  var bound = false;
  var engineHandle = null;
  var lastRpm = 0;
  var sirenHandle = null;
  var sirenType = null;
  var pendingSiren = null;
  var muted = false;
  var warned = false;

  function synth() {
    var s = (window.RC && RC.synth) || null;
    if (!s && !warned && window.console) {
      console.error('RC.audio: RC.synth is not loaded');
      warned = true;
    }
    return s;
  }

  function contextReady(s) {
    return s && s.contextState && s.contextState() !== 'none';
  }

  function ensureEngine(s) {
    if (!s || engineHandle || !contextReady(s)) return;
    engineHandle = s.engine();
    if (engineHandle) engineHandle.start();
    s.setMuted(muted);
  }

  function applyRpm(s, rpm) {
    if (!engineHandle) return;
    /* synth setRpm: 0..1 maps to 800..6000 rpm */
    var r = Math.min(1, Math.max(0, (rpm - 800) / 5200));
    engineHandle.setRpm(r);
  }

  function startSiren(s, type) {
    if (sirenHandle) { sirenHandle.stop(); sirenHandle = null; }
    sirenHandle = s.siren(type);
    sirenType = type;
    /* full level at distance 0; also triggers the synth's lazy build */
    if (sirenHandle && sirenHandle.setPosition) sirenHandle.setPosition(0, 0);
  }

  function flushPending(s) {
    if (pendingSiren) {
      var t = pendingSiren;
      pendingSiren = null;
      startSiren(s, t);
    }
  }

  function init() {
    var s = synth();
    if (!s) return;
    if (!bound) {
      bound = true;
      /* One-time gesture unlock, owned here instead of synth's
         unlockOnGesture (retired below): that helper binds a permanent
         window listener which plays a UI click on every auto-repeat
         keydown whose target is a button — holding a steering key after
         using a HUD button clicked constantly. We create and attach the
         context ourselves on the first gesture. The 'click' listener is
         bound during a click handler still receives that same click as
         it bubbles to window, so the very first button press unlocks. */
      var unlock = function () {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC || typeof s.attach !== 'function') return;
        var ac;
        try { ac = new AC(); } catch (e) { return; }  /* retry on the next gesture */
        s.attach(ac);
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('touchstart', unlock);
        window.removeEventListener('keydown', unlock);
        window.removeEventListener('click', unlock);
        var p = ac.state === 'running' ? Promise.resolve() : ac.resume();
        p.then(function () {
          ensureEngine(s);
          if (lastRpm > 0) applyRpm(s, lastRpm);
          flushPending(s);
        });
      };
      window.addEventListener('pointerdown', unlock);
      window.addEventListener('touchstart', unlock);
      window.addEventListener('keydown', unlock);
      window.addEventListener('click', unlock);
    }
    if (contextReady(s)) {
      ensureEngine(s);
      if (lastRpm > 0) applyRpm(s, lastRpm);
      flushPending(s);
    }
  }

  function engine(rpm) {
    var s = synth();
    if (!s) return;
    lastRpm = rpm || 0;
    if (lastRpm > 0) {
      if (contextReady(s)) {
        ensureEngine(s);
        applyRpm(s, lastRpm);
      }
    } else if (engineHandle) {
      engineHandle.stop();
      engineHandle = null;
    }
  }

  function siren(type) {
    var s = synth();
    if (!s) return;
    if (!type) {
      pendingSiren = null;
      if (sirenHandle) { sirenHandle.stop(); sirenHandle = null; }
      sirenType = null;
      return;
    }
    if (sirenHandle && sirenType === type) return;
    if (!contextReady(s)) {
      pendingSiren = type;       /* started on unlock */
      if (sirenHandle) { sirenHandle.stop(); sirenHandle = null; sirenType = null; }
      return;
    }
    startSiren(s, type);
  }

  function crash(intensity) {
    var s = synth();
    if (s) s.crash(intensity);
  }

  function click() {
    var s = synth();
    if (s) s.click();
  }

  function setMuted(m) {
    muted = !!m;
    var s = synth();
    if (s) s.setMuted(muted);
  }

  function isMuted() { return muted; }

  /* Retire synth's unlockOnGesture for good: its permanent window
     listener is the steering-noise source described in the header, and
     no later module may bind it (intro.js calls it when the intro
     starts). Button clicks keep their sound through the explicit
     RC.audio.click() calls in their own handlers. */
  var synthApi = (window.RC && RC.synth) || null;
  if (synthApi && typeof synthApi.unlockOnGesture === 'function') {
    synthApi.unlockOnGesture = function () {};
  }

  return {
    init: init,
    engine: engine,
    siren: siren,
    crash: crash,
    click: click,
    setMuted: setMuted,
    isMuted: isMuted
  };
})();
