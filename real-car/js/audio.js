/* Real Car — audio: the RC.audio interface (plan.md) backed by the
 * synthesized WebAudio module RC.synth (js/sounds/synth.js). No external
 * audio files; everything is oscillators and generated noise.
 *
 * Interface (kept from the skeleton): RC.audio = { init(), engine(rpm),
 * siren(type), crash(), click(), updateSkid(state), horn(down),
 * setMuted(bool), isMuted(), engineInfo(), sirenInfo(), skidInfo() }.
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
 * rebuild it and the level recovers. On foot the voice fades with the
 * player's distance from the car — full level beside it, silent beyond
 * 45 m, the canon attenuation shape — so a car left idling stays
 * audible nearby and fades as he walks away; driving is unchanged.
 * siren(type): the canon section-2 siren manager beneath the kept
 * wrapper name. The wrapper keeps its call shapes for current callers
 * (a type string, or no argument); every call runs an immediate manager
 * pass, and a 10 Hz watch keeps positions fresh. The manager discovers
 * active siren vehicles from the merged modules as they exist: police
 * cruisers in RC.traffic.vehicles while RC.police.state.wanted > 0 (an
 * active pursuit), and ambulance/firetruck vehicles whose
 * mesh.userData.sirenActive is set (the dispatch module's active
 * emergency run; RC.emergency.active() reports how many). Each active
 * vehicle gets one RC.synth.siren(type, id) handle — the synth owns the
 * canon patterns (police wail 700-1400 Hz over a 4.8 s cycle,
 * ambulance two-tone 950/650 Hz over 1.0 s, fire yelp 1050-1750 Hz with
 * a 0.2 s silence over 0.7 s), the absolute audio-clock scheduling, the
 * fixed phase offset derived from the vehicle id, the 0.08 s fade-in
 * and 0.25 s fade-out, the distance attenuation (full level at 5 m,
 * silent at 150 m), the 8000->1200 Hz distance low-pass and the pan
 * clamp(relX/30,-1,1)*0.8 — and the manager feeds each handle the
 * vehicle's distance and its relative X to the right of the player
 * (from RC.car.state pos/heading) about 10 times per second. The canon
 * cap of four simultaneous sirens is applied here, preferring an
 * active police pursuit and then the nearest vehicles; excess voices
 * and voices beyond 150 m fade out through handle.stop(). All voices
 * stop when the game leaves the play state (pause, busted, menu),
 * matching the engine. sirenInfo() returns a per-voice snapshot
 * (type, id, distance, relX, frequency, waveform, gains, pan, filters)
 * for probes. crash(intensity?) and click() forward to the synth
 * unchanged; setMuted ramps the synth master and the flag is remembered
 * so a context created later starts muted.
 *
 * Section 3 (crash, skid, horn, click): the synth voices carry the
 * canon numbers (crash intensity mapping, skid gain vs slip, horn
 * envelope, click sweep) — verified by node-level probes on a scratch
 * page, since a headless VM cannot audition by ear. updateSkid(state)
 * drives ONE synth skid handle per the canon formula: band-pass
 * 900 + 900*clamp(speedKmh/120, 0, 1) Hz Q 0.9, gain 0.11 *
 * clamp((speedKmh-12)/70, 0, 1) * clamp((slip-0.20)/0.80, 0, 1) capped
 * at 0.11, triggered above 12 km/h with slip above 0.25 or the
 * handbrake. engine() runs the skid pass on every call (app.js calls
 * it each frame while driving) and reads RC.car.state; the merged car
 * module exposes no lateral slip or handbrake yet, so the loop stays
 * silent in game until the physics supplies them — a documented seam,
 * no stand-in. updateSkid({ speedKmh, slip, handbrake }) takes the
 * values explicitly for callers and probes. horn(down) forwards to the
 * synth's canon horn (392/494 Hz triangles, low-pass 2200 Hz, gain
 * 0.12, attack 0.010 s, release 0.080 s, minimum 0.12 s, maximum 1.5 s
 * per press); the merged input map has no horn control yet, so nothing
 * calls it in game — a documented seam for the input task.
 *
 * Button clicks follow the leader ruling M-1811: one click per button
 * activation, every button except Fire, sounded on PRESS (pointerdown)
 * — hold buttons activate on press and their click event only comes at
 * release, which made the sound late and dropped second-finger presses
 * on phones. The release click a press produces is consumed, so nothing
 * sounds on release; explicit RC.audio.click() calls in handlers are
 * deduplicated against the press, and a deferred post-dispatch check
 * supplies the clicks no handler made (including the intro's Skip
 * button, which stops propagation). Disabled controls, auto-repeat keys
 * and the Fire button (its feedback is the gun sound) never click. An
 * activation while the context is suspended — the first unlock or a
 * tab switch — plays its click once the resume resolves, per the canon
 * unlock rule; before the unlock everything stays silent.
 *
 * Diagnostic: skidInfo() returns the last skid pass values for probes.
 * engineInfo() returns a snapshot of the voice (f0, cutoff,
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
  var muted = false;
  var warned = false;

  /* siren manager state (canon section 2) */
  var SIREN_CAP = 4;          /* simultaneous sirens, the canon cap */
  var SIREN_FAR = 150;        /* m — the canon attenuation is silent here */
  /* On foot the engine is heard from where the player stands: full
     level beside the car, silent beyond ENGINE_FAR — the canon
     attenuation shape with the engine's own far line. */
  var ENGINE_NEAR = 5;        /* m — full level beside the car */
  var ENGINE_FAR = 45;        /* m — silent beyond here on foot */
  var sirenVoices = [];       /* { id, type, handle, d, relX } */
  var sirenSeq = 0;
  var sirenIds = (typeof WeakMap === 'function') ? new WeakMap() : null;
  var sirenTimer = null;
  var lastSirenCall = null;

  /* engine voice state (canon section 1) */
  var voice = null;         /* node set of the running engine voice */
  var voiceCtx = null;
  var noiseBuf = null;      /* one reused 2 s white-noise buffer per context */
  var noiseCtx = null;
  var lastGear = 1;
  var pollTimer = null;
  var lastAppState = null;

  /* ambient city bed state (distant traffic hum + day birds) */
  var amb = null;             /* node set of the running ambient bed */
  var ambCtx = null;
  var ambTimer = null;        /* 250 ms ambient pass timer */
  var ambOn = false;          /* bed currently faded in */
  var birdTimer = null;       /* pending chirp-group timeout */
  var ambStats = { chirps: 0, lastChirpAt: null, day: true, state: null };

  /* section-3 state: one skid handle, and the click-mapping delegate */
  var skidHandle = null;
  var skidLast = { active: false, speedKmh: 0, slip: 0, handbrake: false };
  var currentEvent = null;    /* the click event being dispatched */
  var playedFor = null;       /* event whose click already sounded */
  var pendingClick = null;    /* activation waiting for a resume */
  var repeatFlag = false;     /* the last keydown was an auto-repeat */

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

  /* Distance fade for the engine voice while the player is on foot:
     the canon attenuation shape (full at 5 m, squared falloff) with the
     engine's own far line. Driving, or no readable player state, keeps
     the full level — nothing changes there. */
  function engineFade() {
    var ps = null;
    try { ps = RC.player && RC.player.state; } catch (e) {}
    if (!ps || ps.mode !== 'foot' || !ps.pos) return 1;
    var cp = (RC.car && RC.car.state && RC.car.state.pos) || null;
    if (!cp) return 1;
    var dx = ps.pos.x - cp.x, dz = ps.pos.z - cp.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    return Math.pow(clamp(1 - (d - ENGINE_NEAR) / (ENGINE_FAR - ENGINE_NEAR), 0, 1), 2);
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
    v.eg.gain.setTargetAtTime(Math.max(gain * engineFade(), 0.0001), t, 0.05);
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
      if (st !== 'play') stopPlayerSounds();
      if (st === 'pause' && voice) {
        lastRpm = 0;
        stopVoice();
      }
    }, 200);
  }

  /* ---- ambient city bed (distant traffic hum + day birds) ----
   * Mixed under the engine audio. The bed plays in the play state
   * whatever the engine voice is doing, so standing still with the
   * engine off still carries a faint city hum. The hum reuses the
   * shared 2 s noise buffer through a low-pass (white noise loops
   * without a perceptible seam) plus two detuned low sines for body;
   * the filter target random-walks each pass so the bed never repeats
   * audibly. Birds follow the canon section-4 recipe (2200-3200 Hz,
   * 0.08-0.16 s, gain 0.012-0.020, irregular 2-5 s gaps) and chirp
   * only by day. Everything runs through the synth master gain, so
   * mute silences the bed with everything else; pause, menu and the
   * other non-play states fade it out (canon: pause silences loops).
   */
  /* Pre-master. Measured at the master, A-weighted: about 4 dB under the
   * idling engine, so it is heard beside it (at 0.010 through 240 Hz it
   * was lost under it). Driving covers it. */
  var HUM_LEVEL = 0.025;

  function dayNow() {
    try {
      if (RC.daycycle && typeof RC.daycycle.stateAt === 'function' &&
          typeof RC.daycycle.time === 'function') {
        return RC.daycycle.stateAt(RC.daycycle.time()).name === 'day';
      }
    } catch (e) {}
    return true;              /* no daycycle module: treat as day */
  }

  function buildAmbient(ac) {
    var master = RC.synth.outputNode();
    var src = ac.createBufferSource();
    src.buffer = buildNoise(ac);
    src.loop = true;
    var lp = ac.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 400; lp.Q.value = 0.5;
    var hum = ac.createGain(); hum.gain.value = 0.0001;
    src.connect(lp); lp.connect(hum); hum.connect(master);
    var o1 = ac.createOscillator(); o1.type = 'sine'; o1.frequency.value = 55;
    var o2 = ac.createOscillator(); o2.type = 'sine'; o2.frequency.value = 82.4;
    var mix = ac.createGain(); mix.gain.value = 0.35;
    var drone = ac.createGain(); drone.gain.value = 0.0001;
    o1.connect(mix); o2.connect(mix); mix.connect(drone); drone.connect(master);
    src.start(); o1.start(); o2.start();
    amb = { src: src, lp: lp, hum: hum, drone: drone,
            nodes: [src, lp, hum, o1, o2, mix, drone] };
    ambCtx = ac;
  }

  function ensureAmbient() {
    var s = synth();
    if (!contextReady(s)) return null;
    var ac = audioCtx();
    if (!ac) return null;
    if (!amb || ambCtx !== ac) buildAmbient(ac);
    return amb;
  }

  /* One chirp: sine sweep inside the canon 2200-3200 Hz band, 0.08-0.16 s,
   * attack >= 0.005 s, exponential release to 0.0001, slight random pan.
   * Finished nodes stop and disconnect (canon one-shot rule). */
  function chirp(ac, t0, f0, f1, dur, peak, pan) {
    var master = RC.synth.outputNode();
    var o = ac.createOscillator(); o.type = 'sine';
    var g = ac.createGain(); g.gain.value = 0.0001;
    var p = typeof ac.createStereoPanner === 'function' ? ac.createStereoPanner() : null;
    o.frequency.setValueAtTime(f0, t0);
    o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    if (p) { p.pan.value = pan; g.connect(p); p.connect(master); }
    else { g.connect(master); }
    o.start(t0); o.stop(t0 + dur + 0.02);
    o.onended = function () {
      try { o.disconnect(); g.disconnect(); if (p) p.disconnect(); } catch (e) {}
    };
    ambStats.chirps++;
    ambStats.lastChirpAt = Math.round(t0 * 100) / 100;
  }

  function scheduleBirds() {
    var gap = 2 + Math.random() * 3;              /* canon: irregular 2-5 s */
    birdTimer = setTimeout(function () {
      birdTimer = null;
      var a = ensureAmbient();
      if (!a) return;
      var ac = ambCtx;
      /* re-check at fire time: state may have changed during the gap */
      if (appState() !== 'play' || !dayNow() || muted) return;
      if (ac.state !== 'running') { scheduleBirds(); return; }  /* no burst on resume */
      var t = ac.currentTime + 0.02;
      var n = 1 + Math.floor(Math.random() * 3);   /* 1-3 chirps per group */
      for (var i = 0; i < n; i++) {
        var dur = 0.08 + Math.random() * 0.08;     /* 0.08-0.16 s */
        var f0 = 2200 + Math.random() * 1000;      /* 2200-3200 Hz */
        var up = Math.random() < 0.5;
        var f1 = up ? Math.min(3200, f0 + 200 + Math.random() * 400)
                    : Math.max(2200, f0 - 200 - Math.random() * 400);
        var peak = 0.012 + Math.random() * 0.008;  /* 0.012-0.020 */
        chirp(ac, t, f0, f1, dur, peak, (Math.random() * 2 - 1) * 0.5);
        t += dur + 0.06 + Math.random() * 0.06;
      }
      scheduleBirds();
    }, gap * 1000);
  }

  function ambientPass() {
    var a = ensureAmbient();
    if (!a) return;
    var ac = ambCtx, t = ac.currentTime;
    var st = appState();
    var on = st === 'play';
    ambStats.state = st;
    ambStats.day = dayNow();
    if (on !== ambOn) {
      ambOn = on;
      /* fade in 0.25 s / out 0.20 s, same shape as the engine voice */
      [[a.hum.gain, on ? HUM_LEVEL : 0.0001],
       [a.drone.gain, on ? HUM_LEVEL * 0.35 : 0.0001]].forEach(function (r) {
        var g = r[0];
        g.cancelScheduledValues(t);
        g.setValueAtTime(Math.max(g.value, 0.0001), t);
        g.linearRampToValueAtTime(r[1], t + (on ? 0.25 : 0.20));
      });
    }
    /* random-walk filter drift: the bed never repeats audibly */
    a.lp.frequency.setTargetAtTime(340 + Math.random() * 120, t, 0.6);
    var wantBirds = on && ambStats.day && !muted;
    if (wantBirds && !birdTimer) scheduleBirds();
    if (!wantBirds && birdTimer) { clearTimeout(birdTimer); birdTimer = null; }
  }

  function startAmbientWatch() {
    if (ambTimer || !window.setInterval) return;
    ambTimer = window.setInterval(ambientPass, 250);
  }

  /* Diagnostic snapshot of the ambient bed for probes. */
  function ambientInfo() {
    return {
      built: !!amb,
      humGain: amb ? Math.round(amb.hum.gain.value * 10000) / 10000 : 0,
      droneGain: amb ? Math.round(amb.drone.gain.value * 10000) / 10000 : 0,
      chirps: ambStats.chirps,
      lastChirpAt: ambStats.lastChirpAt,
      day: ambStats.day,
      appState: ambStats.state,
      birdTimerPending: !!birdTimer
    };
  }

  /* ---- siren manager (canon section 2) ---- */

  /* Stable numeric id per vehicle object, for the canon phase offset. */
  function vehicleId(v) {
    if (!sirenIds) return 0;
    var id = sirenIds.get(v);
    if (id === undefined) { id = ++sirenSeq; sirenIds.set(v, id); }
    return id;
  }

  function playerFrame() {
    var st = (RC.car && RC.car.state) || null;
    if (!st || !st.pos) return null;
    return { x: st.pos.x, z: st.pos.z, h: st.heading || 0 };
  }

  /* Active siren vehicles from the merged modules as they exist:
     police cruisers while a pursuit is on (RC.police.state.wanted > 0)
     and ambulance/fire vehicles on an active emergency run (the dispatch
     module sets mesh.userData.sirenActive). Positions come from
     RC.traffic.vehicles; the player frame from RC.car.state. */
  function activeSirenList() {
    var out = [];
    var pf = playerFrame();
    if (!pf) return out;
    var vs = (RC.traffic && RC.traffic.vehicles) || [];
    var wanted = 0;
    try {
      wanted = (RC.police && RC.police.state && RC.police.state.wanted) || 0;
    } catch (e) {}
    for (var i = 0; i < vs.length; i++) {
      var v = vs[i];
      if (!v || v.dead || !v.mesh) continue;
      var type = null;
      if (v.type === 'cruiser') {
        if (wanted > 0) type = 'police';
      } else if (v.type === 'ambulance' || v.type === 'firetruck') {
        if (v.mesh.userData && v.mesh.userData.sirenActive) {
          type = v.type === 'firetruck' ? 'fire' : 'ambulance';
        }
      }
      if (!type) continue;
      var dx = v.x - pf.x, dz = v.z - pf.z;
      var d = Math.sqrt(dx * dx + dz * dz);
      if (d > SIREN_FAR) continue;         /* silent beyond the canon range */
      /* relative X to the right of the player; heading convention:
         forward (-sin h, -cos h), so right is (cos h, -sin h) */
      var relX = dx * Math.cos(pf.h) - dz * Math.sin(pf.h);
      out.push({ v: v, type: type, d: d, relX: relX, police: type === 'police' });
    }
    return out;
  }

  function stopAllSirens() {
    for (var i = 0; i < sirenVoices.length; i++) {
      try { sirenVoices[i].handle.stop(); } catch (e) {}
    }
    sirenVoices = [];
  }

  /* One manager pass: discover, apply the canon cap (four simultaneous
     sirens, preferring an active police pursuit and then the nearest
     vehicles; excess fade out), and feed each kept handle its distance
     and pan. Runs about 10 times per second and on every wrapper call. */
  function sirenPass() {
    if (appState() !== 'play') { stopAllSirens(); return; }
    var list = activeSirenList();
    list.sort(function (a, b) {
      if (a.police !== b.police) return a.police ? -1 : 1;
      return a.d - b.d;
    });
    var keep = {};
    var i, it, id;
    for (i = 0; i < list.length && i < SIREN_CAP; i++) {
      keep[vehicleId(list[i].v)] = true;
    }
    for (i = sirenVoices.length - 1; i >= 0; i--) {
      if (!keep[sirenVoices[i].id]) {
        try { sirenVoices[i].handle.stop(); } catch (e) {}
        sirenVoices.splice(i, 1);
      }
    }
    for (i = 0; i < list.length && i < SIREN_CAP; i++) {
      it = list[i];
      id = vehicleId(it.v);
      var sv = null;
      for (var j = 0; j < sirenVoices.length; j++) {
        if (sirenVoices[j].id === id) { sv = sirenVoices[j]; break; }
      }
      if (!sv) {
        var s = synth();
        if (!s || typeof s.siren !== 'function') continue;
        sv = { id: id, type: it.type, handle: s.siren(it.type, id), d: it.d, relX: it.relX };
        sirenVoices.push(sv);
      }
      sv.d = it.d;
      sv.relX = it.relX;
      try { sv.handle.setPosition(it.d, it.relX); } catch (e) {}
    }
  }

  function startSirenWatch() {
    if (sirenTimer || !window.setInterval) return;
    sirenTimer = window.setInterval(sirenPass, 100);   /* ~10x per second */
  }

  function init() {
    var s = synth();
    if (!s) return;
    watchAppState();
    startAmbientWatch();
    startSirenWatch();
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
          sirenPass();
          /* An activation that was pended before the context existed
             (canon: the first tap's click sounds after resume). */
          if (pendingClick) {
            var pe = pendingClick;
            pendingClick = null;
            playClickFor(pe);
          }
        });
      };
      window.addEventListener('pointerdown', unlock);
      window.addEventListener('touchstart', unlock);
      window.addEventListener('keydown', unlock);
      window.addEventListener('click', unlock);
      /* Bound after the unlock listeners so that on the first tap the
         unlock runs first at the window and the delegate already sees
         a context when it decides how to play the click. */
      bindClickMapping();
    }
    if (contextReady(s)) {
      ensureEngine(s);
      sirenPass();
    }
  }

  /* The player has already moved when the shell calls engine each frame.
     Listen for successful transitions, not key or button presses. */
  var lastMode = null;
  var stepPhase = 0.7;
  var lastFootTime = 0;
  var playerVoices = [];

  function fadePlayerVoices() {
    while (playerVoices.length) playerVoices.pop().stop(0.01);
  }

  function stopPlayerSounds() {
    lastMode = null;
    stepPhase = 0.7;
    fadePlayerVoices();
  }

  function playerSounds(s) {
    var player = RC.player && RC.player.state;
    var mode = player && player.mode;
    if ((mode !== 'foot' && mode !== 'driving') || muted ||
        s.contextState() !== 'running' || appState() !== 'play') {
      stopPlayerSounds();
      return;
    }
    var changed = lastMode && mode !== lastMode;
    lastMode = mode;
    if (changed) {
      /* Latch, low door-panel impact and a short muffled rattle. */
      var t = audioCtx().currentTime;
      fadePlayerVoices();
      playerVoices.push(s.noiseVoice({ dur: 0.04, peak: 0.16, release: 0.03,
        filter: { type: 'bandpass', freq: 1850, q: 1.1 } }));
      playerVoices.push(s.oscVoice({ when: t + 0.022, freq: 142, freqEnd: 58,
        dur: 0.19, peak: 0.16, release: 0.16 }));
      playerVoices.push(s.noiseVoice({ when: t + 0.022, dur: 0.16, peak: 0.32, release: 0.13,
        filter: { type: 'lowpass', freq: 720, freqEnd: 180, q: 1.3 } }));
    }
    var speed = Math.abs(player.speed || 0);
    if (mode !== 'foot' || speed < 0.1 || changed) {
      stepPhase = 0.7;
      return;
    }

    /* Start with a short first step. A longer running stride keeps
       the cadence near two steps/s walking and three/s running. */
    var now = audioCtx().currentTime;
    var pace = clamp(speed / 4.2, 0, 1);
    var stride = 0.55 + 0.75 * pace;
    stepPhase += Math.min(0.05, now - lastFootTime) * speed / stride;
    lastFootTime = now;
    if (stepPhase < 1) return;
    stepPhase -= 1;
    var variation = 0.94 + Math.random() * 0.12;
    fadePlayerVoices();
    playerVoices.push(s.noiseVoice({ dur: 0.115, peak: 0.12 + pace * 0.08, release: 0.095,
      rate: variation, filter: { type: 'lowpass', freq: 540 * variation, q: 1.5 } }));
    playerVoices.push(s.noiseVoice({ when: now + 0.026, dur: 0.085,
      peak: 0.035 + pace * 0.025, release: 0.065, rate: variation,
      filter: { type: 'bandpass', freq: 1650 * variation, q: 0.85 } }));
  }

  function engine(rpm) {
    var s = synth();
    if (!s) return;
    watchAppState();
    startAmbientWatch();
    skidPass();          /* the skid loop rides this per-frame call */
    lastRpm = rpm || 0;
    if (lastRpm > 0) playerSounds(s);
    else stopPlayerSounds();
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

  /* The kept wrapper: same name and call shapes as the skeleton (a type
     string, or no argument). Every call runs an immediate manager pass —
     the canon state of the merged modules decides what sounds, so a
     caller's request takes effect at once and a stop call fades the
     voices whose vehicles went inactive. */
  function siren(type) {
    if (!synth()) return;
    lastSirenCall = type || null;
    startSirenWatch();
    sirenPass();
  }

  function crash(intensity) {
    var s = synth();
    if (s) s.crash(intensity);
  }

  /* Explosion: a deeper, longer crash for a burning car's boom — low
   * thump, body noise sweeping down, and a short debris crackle, all
   * composed from the synth's one-shot voices so the synth module
   * itself stays untouched. Same master and mute as every other sound. */
  function explosion() {
    var s = synth();
    if (!s || !contextReady(s)) return;
    var t = audioCtx().currentTime;
    s.oscVoice({ when: t, type: 'triangle', freq: 90, freqEnd: 28,
      dur: 0.9, peak: 0.5, release: 0.7 });
    s.noiseVoice({ when: t, dur: 1.4, peak: 0.45, release: 1.0,
      filter: { type: 'lowpass', freq: 1400, freqEnd: 60, q: 0.7 } });
    s.noiseVoice({ when: t + 0.12, dur: 0.5, peak: 0.12, release: 0.4,
      filter: { type: 'bandpass', freq: 2600, q: 0.8 } });
  }

  function click() {
    var s = synth();
    if (!s) return;
    /* Before the unlock there is no context: stay silent and unmarked,
       so the delegate can still play this activation's click once the
       resume resolves (canon: the first tap's click sounds after
       resume, and nothing sounds before the unlock). */
    if (s.contextState && s.contextState() === 'none') return;
    /* A keyboard activation caused by an auto-repeat keydown is a held
       button, not a new activation: it never clicks (canon section 3).
       Outside an event dispatch currentEvent is null, so programmatic
       calls (round complete, empty magazine) always sound. */
    if (currentEvent && currentEvent.detail === 0 && repeatFlag) return;
    /* The press already sounded for this activation (pointerdown plays
       it); a handler's own call on release must not double it. The flag
       is consumed by the deferred click check, not here. */
    if (currentEvent) {
      var b = buttonOf(currentEvent);
      if (b && b.__t175Press) return;
    }
    s.click();
    playedFor = currentEvent;
  }

  function setMuted(m) {
    muted = !!m;
    if (muted) stopPlayerSounds();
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

  /* Diagnostic snapshot of the siren manager for probes: per-voice type,
     id, distance, relative X, current oscillator frequency and waveform,
     gains, pan and filters, plus the cap and the last wrapper call. */
  function sirenInfo() {
    var voices = [];
    for (var i = 0; i < sirenVoices.length; i++) {
      var sv = sirenVoices[i];
      var n = (sv.handle && sv.handle.n) || null;
      voices.push({
        type: sv.type,
        id: sv.id,
        d: Math.round(sv.d * 10) / 10,
        relX: Math.round(sv.relX * 10) / 10,
        level: Math.round((sv.handle.level || 0) * 10000) / 10000,
        freq: n && n.osc ? Math.round(n.osc.frequency.value * 10) / 10 : null,
        wave: n && n.osc ? n.osc.type : null,
        gain: n ? Math.round(n.gain.gain.value * 10000) / 10000 : null,
        gate: n ? Math.round(n.gate.gain.value * 10000) / 10000 : null,
        pan: n && n.pan ? Math.round(n.pan.pan.value * 1000) / 1000 : null,
        distLp: n ? Math.round(n.distLp.frequency.value) : null,
        srcLp: n ? Math.round(n.srcLp.frequency.value) : null
      });
    }
    var s = synth();
    var emergencies = null;
    try {
      emergencies = (RC.emergency && typeof RC.emergency.active === 'function')
        ? RC.emergency.active() : null;
    } catch (e) {}
    return {
      appState: appState(),
      context: s && s.contextState ? s.contextState() : 'none',
      cap: SIREN_CAP,
      far: SIREN_FAR,
      lastCall: lastSirenCall,
      emergencies: emergencies,
      candidates: activeSirenList().length,
      count: voices.length,
      voices: voices
    };
  }

  /* ---- section 3: skid, horn and the button-click mapping ---- */

  /* Car state for the skid pass, from the merged modules as they
     exist. car.js supplies slip, handbrake and groundSpeed (speed over
     the ground, slide included — forward speed alone collapses once
     the car is sideways, which would cut the loop mid-slide). The
     canon starts the loop above 12 km/h on slip above 0.25 OR the
     handbrake; the synth re-gates on slip, so the handbrake alternative
     is fed as a slip floor just over the gate — the gain stays
     slip-driven, so a handbrake-only pull stays quiet. */
  function skidStateFromGame() {
    var st = (RC.car && RC.car.state) || {};
    var slip = 0;
    if (typeof st.slip === 'number') slip = st.slip;
    else if (typeof st.lateralSlip === 'number') slip = st.lateralSlip;
    var handbrake = st.handbrake === true;
    if (!handbrake) {
      try {
        var inp = RC.core && RC.core.input && RC.core.input.state
          ? RC.core.input.state() : null;
        handbrake = !!(inp && inp.handbrake);
      } catch (e) {}
    }
    return {
      speedKmh: Math.abs(typeof st.groundSpeed === 'number'
        ? st.groundSpeed : (st.speed || 0)) * 3.6,
      slip: handbrake ? Math.max(slip, 0.26) : slip,
      handbrake: handbrake
    };
  }

  /* One pass of the skid loop onto the single synth handle. An
     explicit state (updateSkid) is fed as given; the internal pass
     from engine() reads the car and stays silent outside play. The
     synth applies the canon trigger (above 12 km/h, slip above 0.25)
     and the gain formula itself. */
  function skidPass(state) {
    var s = synth();
    if (!s || typeof s.skid !== 'function') return;
    if (!skidHandle) skidHandle = s.skid();
    var st = state || skidStateFromGame();
    var live = !!state || appState() === 'play';
    var speedKmh = live ? Math.max(0, st.speedKmh || 0) : 0;
    var slip = live ? Math.max(0, st.slip || 0) : 0;
    var active = live && (st.active !== undefined ? !!st.active
      : (slip > 0.25 || !!st.handbrake));
    try { skidHandle.set(active, speedKmh, slip); } catch (e) {}
    skidLast = { active: active, speedKmh: speedKmh, slip: slip,
      handbrake: !!st.handbrake };
  }

  function updateSkid(state) { skidPass(state); }

  /* Diagnostic snapshot of the skid loop for probes: the last values
     fed to the synth handle, whether the handle exists, and the app
     state. The synth keeps its own nodes private, so the canon numbers
     themselves are verified on a scratch page with a node-log harness. */
  function skidInfo() {
    var s = synth();
    return {
      built: !!skidHandle,
      active: skidLast.active,
      speedKmh: Math.round(skidLast.speedKmh * 10) / 10,
      slip: Math.round(skidLast.slip * 100) / 100,
      handbrake: skidLast.handbrake,
      appState: appState(),
      context: s && s.contextState ? s.contextState() : 'none'
    };
  }

  function horn(down) {
    var s = synth();
    if (s && typeof s.horn === 'function') s.horn(down);
  }

  /* ---- button-click mapping (leader ruling M-1811) ---- */

  function buttonOf(ev) {
    var t = ev && ev.target;
    while (t && t !== document) {
      if (t.tagName === 'BUTTON') return t;
      t = t.parentNode;
    }
    return null;
  }

  function clickDisabled(b) {
    return !!(b.disabled || b.getAttribute('aria-disabled') === 'true' ||
      (b.classList && b.classList.contains('disabled')));
  }

  function fireButton(b) { return /fire/i.test(b.id || ''); }

  function playClickFor(ev) {
    var s = synth();
    if (!s) return false;
    s.click();
    playedFor = ev;
    return true;
  }

  /* Play the click for one activation now, or once the context resumes
     (first unlock, tab switch). Before the unlock there is no context:
     remember the activation so the unlock plays it when the resume
     resolves (canon unlock rule). Returns true when the click was
     played or pended. */
  function playOrPend(ev) {
    var s = synth();
    if (!s) return false;
    var st = s.contextState ? s.contextState() : 'none';
    if (st === 'none') { pendingClick = ev; return true; }
    if (st === 'running') return playClickFor(ev);
    var ac = audioCtx();
    if (!ac || typeof ac.resume !== 'function') return false;
    pendingClick = ev;
    var p = ac.resume();
    if (p && typeof p.then === 'function') {
      p.then(function () {
        if (pendingClick === ev) { pendingClick = null; playClickFor(ev); }
      });
    } else {
      pendingClick = null;
      playClickFor(ev);
    }
    return true;
  }

  /* Press feedback: a button clicks when it is PRESSED, not when it is
     released. Hold buttons (gas, brake, steering) activate on
     pointerdown and their click event only arrives at release — waiting
     for click made the sound late and dropped second-finger presses on
     phones, which produce no click event at all. The press marks the
     button; the release click it produces is consumed below, so nothing
     sounds on release. Bound in the capture phase so a handler that
     stops propagation cannot hide the press. */
  function onButtonPress(ev) {
    var b = buttonOf(ev);
    if (!b || clickDisabled(b) || fireButton(b)) return;
    if (playOrPend(ev)) b.__t175Press = true;
  }

  /* One click per activation, decided AFTER the dispatch: button
     handlers may call RC.audio.click() themselves (marked through
     playedFor), and the intro's Skip button stops propagation, which a
     bubble-only listener would never see. Bound in both phases so the
     very first tap — whose listeners are bound during its own
     dispatch — is still caught at the window bubble. */
  function onButtonClick(ev) {
    if (ev.__t175Scheduled) return;
    ev.__t175Scheduled = true;
    var b = buttonOf(ev);
    var heldKey = ev.detail === 0 && repeatFlag;
    window.setTimeout(function () {
      if (!b || clickDisabled(b) || fireButton(b)) return;
      if (heldKey) return;                          /* held key: no repeat */
      if (playedFor === ev) return;                 /* handler already clicked */
      if (ev.detail > 0 && b.__t175Press) {         /* this click is a press's release */
        b.__t175Press = false;
        return;
      }
      playOrPend(ev);
    }, 0);
  }

  function bindClickMapping() {
    if (!window.addEventListener) return;
    /* Capture listeners run before the button's own handlers, so
       currentEvent is set when an explicit click() marks its event,
       and repeatFlag is fresh when a keyboard activation clicks. */
    window.addEventListener('click', function (ev) { currentEvent = ev; }, true);
    window.addEventListener('keydown', function (ev) { repeatFlag = !!ev.repeat; }, true);
    window.addEventListener('keyup', function () { repeatFlag = false; }, true);
    window.addEventListener('pointerdown', onButtonPress, true);
    window.addEventListener('click', onButtonClick, true);
    window.addEventListener('click', onButtonClick);
    /* Registered after the delegate: once the dispatch has bubbled
       through, no click() call belongs to that event any more. */
    window.addEventListener('click', function () { currentEvent = null; });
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
    explosion: explosion,
    click: click,
    updateSkid: updateSkid,
    skidInfo: skidInfo,
    horn: horn,
    setMuted: setMuted,
    isMuted: isMuted,
    engineInfo: engineInfo,
    ambientInfo: ambientInfo,
    sirenInfo: sirenInfo
  };
})();
