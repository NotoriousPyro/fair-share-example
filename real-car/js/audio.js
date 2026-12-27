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
 * unlockOnGesture helper stays retired (see the note at the bottom of
 * this file): its permanent window listener played a UI click on every
 * auto-repeat keydown whose target was a button, so holding a steering
 * key after using a HUD button clicked constantly. Calling init() again
 * after the unlock (later button taps) starts anything pending
 * immediately. Before the first gesture every function is a silent
 * no-op.
 *
 * engine(rpm): the canon section-1 engine and road audio. app.js calls
 * it every frame while driving; each call reads the car state — rpm
 * (clamped 800..6000), speed, gear, throttle — and drives ONE continuous
 * voice built on the synth foundation (context and master come from
 * RC.synth.outputNode()): three oscillators (sawtooth f0 gain 0.50,
 * triangle 2*f0 gain 0.30, triangle 3*f0 gain 0.20) through one
 * low-pass (Q 0.7) and a 30 Hz high-pass, plus a looped noise layer
 * band-passed at 4*f0 (Q 0.8, gain 0.008 + 0.020*r), then tire
 * (low-pass 250 Hz, gain 0.018*v) and wind (high-pass 700 Hz, gain
 * 0.035*v*v) layers from one reused 2 s noise buffer, with
 * v = clamp(speedKmh/140, 0, 1). f0 = 45 + 155*r Hz with
 * r = clamp((rpm-800)/5200, 0, 1); engine gain = 0.035 + 0.085*r +
 * 0.025*throttle (closed-throttle overrun above 2000 rpm *0.80,
 * braking *0.85); cutoff = 450 + 2400*r + 900*throttle clamped to
 * 450..4200 Hz. Frequency smoothing 0.06 s, gain/filter 0.04-0.08 s,
 * tire/wind smoothing 0.10/0.15 s; oscillators are never recreated
 * per frame. At standstill the voice holds an 800 rpm idle with a slow
 * 4 Hz +/-15 rpm modulation and no wind layer. Gear changes (physics
 * supplies the shift points) only apply audio envelopes on a trim
 * gain: upshift torque cut to 70% for 100 ms then restore over 120 ms,
 * downshift rev-match blip +10% for ~90 ms, kickdown (full throttle
 * below 2200 rpm) +15% for 120 ms — frequency always follows the
 * physical rpm, never swept artificially, and the trim never drops
 * below 0.70 so there is no silent gap. rpm <= 0 fades the engine out
 * over 0.20 s (menu / round end / pause); driving again fades in over
 * 0.25 s. A 200 ms watch on RC.app.getState() stops the voice whenever
 * the game is paused — including synthetic setState pauses that bypass
 * the hud button — so the per-frame engine calls after unpause always
 * rebuild it and the level recovers.
 * siren(type), crash(intensity?) and click() forward to the synth
 * unchanged; setMuted ramps the synth master and the flag is remembered
 * so a context created later starts muted.
 *
 * Diagnostic: engineInfo() returns a snapshot of the voice (f0, cutoff,
 * gains, trim, gear, app state) for probes, or null when silent.
 *
 * Classic script, self-registers on window.RC, touches WebAudio only
 * inside function bodies (through RC.synth).
 */
window.RC = window.RC || {};
RC.audio = (function () {
  'use strict';

  var bound = false;
  var lastRpm = 0;
  var sirenHandle = null;
  var sirenType = null;
  var pendingSiren = null;
  var muted = false;
  var warned = false;

  /* engine voice state (canon section 1) */
  var voice = null;         /* node set of the running engine voice */
  var voiceCtx = null;
  var noiseBuf = null;      /* one reused 2 s white-noise buffer per context */
  var noiseCtx = null;
  var lastGear = 1;
  var pollTimer = null;
  var lastAppState = null;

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

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  /* The live context behind the synth master gain (null before unlock). */
  function audioCtx() {
    var s = synth();
    if (!s || typeof s.outputNode !== 'function') return null;
    var m = s.outputNode();
    return m && m.context ? m.context : null;
  }

  function buildNoise(ac) {
    if (noiseBuf && noiseCtx === ac) return noiseBuf;
    var len = Math.floor(ac.sampleRate * 2);
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    noiseCtx = ac;
    return noiseBuf;
  }

  /* One continuous engine voice per canon section 1, connected to the
     synth master gain. Built once per start, never per frame. */
  function buildVoice(ac) {
    var master = RC.synth.outputNode();
    var buf = buildNoise(ac);
    var out = ac.createGain(); out.gain.value = 0.0001;
    var trim = ac.createGain(); trim.gain.value = 1;   /* shift envelopes */
    var eg = ac.createGain(); eg.gain.value = 0.0001;
    var lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 450; lp.Q.value = 0.7;
    var hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 30;
    var o1 = ac.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 45;
    var g1 = ac.createGain(); g1.gain.value = 0.50;
    var o2 = ac.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 90;
    var g2 = ac.createGain(); g2.gain.value = 0.30;
    var o3 = ac.createOscillator(); o3.type = 'triangle'; o3.frequency.value = 135;
    var g3 = ac.createGain(); g3.gain.value = 0.20;
    o1.connect(g1); o2.connect(g2); o3.connect(g3);
    g1.connect(lp); g2.connect(lp); g3.connect(lp);
    var noise = ac.createBufferSource(); noise.buffer = buf; noise.loop = true;
    var bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 180; bp.Q.value = 0.8;
    var ng = ac.createGain(); ng.gain.value = 0.0001;
    noise.connect(bp); bp.connect(ng); ng.connect(lp);
    lp.connect(hp); hp.connect(eg); eg.connect(trim); trim.connect(out); out.connect(master);
    var tire = ac.createBufferSource(); tire.buffer = buf; tire.loop = true;
    var tlp = ac.createBiquadFilter(); tlp.type = 'lowpass'; tlp.frequency.value = 250;
    var tg = ac.createGain(); tg.gain.value = 0.0001;
    tire.connect(tlp); tlp.connect(tg); tg.connect(out);
    var wind = ac.createBufferSource(); wind.buffer = buf; wind.loop = true;
    var whp = ac.createBiquadFilter(); whp.type = 'highpass'; whp.frequency.value = 700;
    var wg = ac.createGain(); wg.gain.value = 0.0001;
    wind.connect(whp); whp.connect(wg); wg.connect(out);
    var t = ac.currentTime;
    o1.start(t); o2.start(t); o3.start(t); noise.start(t); tire.start(t); wind.start(t);
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(1, t + 0.25);   /* fade in 0.25 s */
    voiceCtx = ac;
    return { out: out, trim: trim, eg: eg, lp: lp, hp: hp,
             o1: o1, o2: o2, o3: o3, g1: g1, g2: g2, g3: g3,
             bp: bp, ng: ng, noise: noise,
             tire: tire, tlp: tlp, tg: tg, wind: wind, whp: whp, wg: wg,
             sources: [o1, o2, o3, noise, tire, wind],
             nodes: [out, trim, eg, lp, hp, o1, o2, o3, g1, g2, g3,
                     bp, ng, noise, tire, tlp, tg, wind, whp, wg] };
  }

  function stopVoice() {
    if (!voice || !voiceCtx) { voice = null; voiceCtx = null; return; }
    var v = voice, ac = voiceCtx, t = ac.currentTime;
    voice = null;
    voiceCtx = null;
    v.out.gain.cancelScheduledValues(t);
    v.out.gain.setValueAtTime(Math.max(v.out.gain.value, 0.0001), t);
    v.out.gain.exponentialRampToValueAtTime(0.0001, t + 0.20);   /* fade out 0.20 s */
    v.sources.forEach(function (s) { try { s.stop(t + 0.25); } catch (e) {} });
    v.o1.onended = function () {
      v.nodes.forEach(function (n) { try { n.disconnect(); } catch (e) {} });
    };
  }

  function ensureVoice() {
    var ac = audioCtx();
    if (!ac) return null;
    if (!voice || voiceCtx !== ac) {
      if (voice) stopVoice();
      voice = buildVoice(ac);
      lastGear = ((RC.car && RC.car.state && RC.car.state.gear) || 1);
    }
    return voice;
  }

  /* Shift audio envelopes only — the physics gearbox owns the gears. */
  function shiftEnvelope(v, t, up, kick) {
    var g = v.trim.gain;
    var peak = up ? 0.70 : (kick ? 1.15 : 1.10);
    var hold = up ? 0.10 : (kick ? 0.12 : 0.09);
    var restore = up ? 0.12 : 0.06;
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.max(g.value, 0.0001), t);
    g.linearRampToValueAtTime(peak, t + 0.02);                 /* click-free */
    g.setValueAtTime(peak, t + 0.02 + hold);
    g.linearRampToValueAtTime(1, t + 0.02 + hold + restore);
  }

  /* Per-frame canon mapping from the car state onto the voice. */
  function updateVoice(rpmArg) {
    var v = ensureVoice();
    if (!v) return;
    var ac = voiceCtx, t = ac.currentTime;
    var st = (RC.car && RC.car.state) || {};
    var speed = Math.abs(st.speed || 0);                 /* m/s */
    var speedKmh = speed * 3.6;
    var throttle = st.throttle ? 1 : 0;
    var brake = 0;
    try { brake = (RC.core && RC.core.input && RC.core.input.state().brake) ? 1 : 0; } catch (e) {}
    var rpm = clamp(rpmArg === undefined ? (st.rpm || 800) : rpmArg, 800, 6000);
    /* idle: hold 800 rpm with a slow 4 Hz +/-15 rpm modulation */
    if (speed < 0.2) rpm = 800 + 15 * Math.sin(2 * Math.PI * 4 * t);
    var r = clamp((rpm - 800) / 5200, 0, 1);
    var f0 = 45 + 155 * r;
    var gain = 0.035 + 0.085 * r + 0.025 * throttle;
    if (throttle < 0.05 && rpm > 2000) gain *= 0.80;      /* closed-throttle overrun */
    if (brake) gain *= 0.85;                              /* braking load cue */
    var cutoff = clamp(450 + 2400 * r + 900 * throttle, 450, 4200);
    v.o1.frequency.setTargetAtTime(f0, t, 0.06);
    v.o2.frequency.setTargetAtTime(2 * f0, t, 0.06);
    v.o3.frequency.setTargetAtTime(3 * f0, t, 0.06);
    v.bp.frequency.setTargetAtTime(4 * f0, t, 0.06);
    v.lp.frequency.setTargetAtTime(cutoff, t, 0.06);
    v.ng.gain.setTargetAtTime(Math.max(0.008 + 0.020 * r, 0.0001), t, 0.06);
    v.eg.gain.setTargetAtTime(Math.max(gain, 0.0001), t, 0.05);
    var vv = clamp(speedKmh / 140, 0, 1);
    v.tg.gain.setTargetAtTime(Math.max(0.018 * vv, 0.0001), t, 0.10);
    v.wg.gain.setTargetAtTime(Math.max(0.035 * vv * vv, 0.0001), t, 0.15);
    var gear = st.gear || 1;
    if (gear !== lastGear) {
      var up = gear > lastGear;
      var kick = !up && throttle > 0.85 && rpm < 2200;
      shiftEnvelope(v, t, up, kick);
      lastGear = gear;
    }
  }

  function ensureEngine(s) {
    if (!contextReady(s)) return;
    if (lastRpm > 0) updateVoice(lastRpm);
  }

  function appState() {
    try { return RC.app && RC.app.getState ? RC.app.getState() : null; } catch (e) { return null; }
  }

  /* Pause watch: stop the voice whenever the game reports 'pause' —
     including synthetic setState pauses that bypass the hud button — so
     the per-frame engine calls after unpause rebuild it and the level
     always recovers (fade-in 0.25 s). */
  function watchAppState() {
    if (pollTimer || !window.setInterval) return;
    pollTimer = window.setInterval(function () {
      var st = appState();
      if (st === lastAppState) return;
      lastAppState = st;
      if (st === 'pause' && voice) {
        lastRpm = 0;
        stopVoice();
      }
    }, 200);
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
    watchAppState();
    if (!bound) {
      bound = true;
      /* One-time gesture unlock, owned here instead of synth's
         unlockOnGesture (retired below): that helper binds a permanent
         window listener which played a UI click on every auto-repeat
         keydown whose target was a button — holding a steering key after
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
      flushPending(s);
    }
  }

  function engine(rpm) {
    var s = synth();
    if (!s) return;
    watchAppState();
    lastRpm = rpm || 0;
    if (appState() === 'pause') {
      /* paused: loops stay silent even for synthetic engine calls */
      stopVoice();
      return;
    }
    if (lastRpm > 0) {
      if (contextReady(s)) updateVoice(lastRpm);
    } else {
      stopVoice();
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

  /* Diagnostic snapshot of the engine voice for probes (null when
     silent): f0, cutoff, gains, trim, gear and the app state. */
  function engineInfo() {
    if (!voice || !voiceCtx) return null;
    var st = (RC.car && RC.car.state) || {};
    return {
      f0: Math.round(voice.o1.frequency.value * 10) / 10,
      cutoff: Math.round(voice.lp.frequency.value),
      engineGain: Math.round(voice.eg.gain.value * 10000) / 10000,
      noiseGain: Math.round(voice.ng.gain.value * 10000) / 10000,
      tireGain: Math.round(voice.tg.gain.value * 10000) / 10000,
      windGain: Math.round(voice.wg.gain.value * 10000) / 10000,
      outGain: Math.round(voice.out.gain.value * 10000) / 10000,
      trim: Math.round(voice.trim.gain.value * 1000) / 1000,
      gear: st.gear || 1,
      rpm: Math.round((st.rpm || 0) * 10) / 10,
      speedKmh: Math.round(Math.abs(st.speed || 0) * 3.6 * 10) / 10,
      appState: appState()
    };
  }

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
    isMuted: isMuted,
    engineInfo: engineInfo
  };
})();
