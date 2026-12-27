/* Real Car — js/sounds/synth.js: all game audio, synthesized at runtime.
 * Classic script; defines window.RC.synth. No external audio files,
 * samples, fetches or URLs — oscillators, a generated noise buffer,
 * filters, gains and a stereo panner only, so a double-clicked
 * index.html works over file:// as well as HTTP. Character and mix
 * follow projects/real-car/sound-design.md.
 *
 * Interface (consumers call these):
 *   engine()            -> { start(), stop(), setRpm(r) } — one continuous
 *                         engine voice; pitch, loudness and filter cutoff
 *                         rise with r (0..1 maps to 800..6000 rpm):
 *                         f0 = 45 + 155*r Hz, gain = 0.035 + 0.085*r,
 *                         cutoff = 450 + 2400*r Hz (clamped 450..4200).
 *                         Optional extras for the world:
 *                         setThrottle(0..1), setSpeed(kmh) (tire/wind
 *                         layers), setBraking(bool) (load cues).
 *                         start() fades in over 0.25 s, stop() out over
 *                         0.20 s; oscillators are never recreated per frame.
 *   siren(type, id?)    -> handle { stop(), setPosition(d, relX) } for
 *                         'police' (slow wail 700-1400 Hz, 4.8 s cycle),
 *                         'ambulance' (two-tone 950/650 Hz, 1.0 s cycle),
 *                         'fire' (fast yelp 1050-1750 Hz with a 0.2 s
 *                         silence, 0.7 s cycle). Patterns are scheduled on
 *                         the absolute audio clock ~10 minutes ahead with
 *                         a fixed phase offset from id; fade-in 0.08 s,
 *                         fade-out 0.25 s. setPosition applies the doc's
 *                         distance attenuation (full at 5 m, silent at
 *                         150 m), distance low-pass 8000->1200 Hz and pan
 *                         clamp(relX/30,-1,1)*0.8. At most 4 sirens sound
 *                         at once; excess voices fade out. The handle is
 *                         returned immediately, even before the first
 *                         gesture; the graph is built on the first
 *                         setPosition() once a context exists, so a handle
 *                         created at load starts sounding after unlock.
 *   crash(intensity?)   — noise burst + low thump + metallic partials per
 *                         the doc; intensity 0..1 (default 0.5), 100 ms
 *                         retrigger cooldown, at most 3 voices, total
 *                         under 0.9 s. Light contacts stay restrained.
 *   skid()              -> handle { set(active, speedKmh, slip), stop() } —
 *                         one continuous filtered-noise loop; gain follows
 *                         the doc's speed/slip formula (cap 0.11), attack
 *                         ~0.06 s, release ~0.18 s after the trigger has
 *                         been false for 0.15 s. The handle is returned
 *                         immediately; the loop is built on the first
 *                         set() once a context exists.
 *   horn(down?)         — two-tone 392+494 Hz through a 2200 Hz low-pass,
 *                         total pre-master gain 0.12, attack 0.010 s,
 *                         release 0.080 s. horn(true) or horn() starts
 *                         (a bare call is a 0.25 s blast), horn(false)
 *                         releases; minimum 0.12 s and maximum 1.5 s per
 *                         press so a stuck input cannot drone.
 *   trafficHorn(d, relX?, dur?) — other vehicles' horn per sound-design.md
 *                         sec.3: the same two-tone recipe as the player
 *                         horn (392+494 Hz triangles, 2200 Hz low-pass) at
 *                         HALF its gain (0.06 pre-master), one single blast
 *                         of dur seconds (default 0.4, clamped 0.25..0.50),
 *                         attack 0.010 s / release 0.080 s, with the sirens'
 *                         distance attenuation (full at 5 m, silent at
 *                         150 m), distance low-pass 8000->1200 Hz and pan
 *                         clamp(relX/30,-1,1)*0.8. One call = one blast,
 *                         never scheduled in a loop; 0.2 s retrigger
 *                         cooldown. Silent no-op before the first gesture.
 *   click()             — quiet UI click: triangle 1400->900 Hz over
 *                         0.040 s, peak 0.035, plus a short high-passed
 *                         noise tick. One call = one click.
 *   unlockOnGesture(cb?) — phone autoplay rule: creates the AudioContext
 *                         lazily on the first pointerdown/touchstart/
 *                         click/keydown, guarded so only one context is
 *                         ever created, calls resume() in the handler,
 *                         starts a one-sample silent probe, plays the UI
 *                         click when the gesture hit a button, re-resumes
 *                         on later gestures after a tab switch, and calls
 *                         cb() once unlocked. Before the first gesture
 *                         every sound function is a silent no-op — no
 *                         throw, no autoplay error.
 *   setMuted(bool)      — ramps the master gain to 0.0001 over 0.04 s /
 *                         back to 0.70 over 0.08 s. Persisting the mute
 *                         flag in the save is the caller's job.
 *   attach(ac)          — test hook: bind the synth to an externally
 *                         created (Offline)AudioContext and reset state.
 *                         Normal play uses unlockOnGesture() instead.
 *                         Handles built before attach() keep their old
 *                         graph — create fresh handles after attaching.
 *   outputNode()        — diagnostic: the master gain node (for tapping
 *                         an analyser in tests).
 *   contextState()      — diagnostic: 'none' | the AudioContext state.
 *
 * Mix (sound-design.md): sources -> master gain 0.70 -> compressor
 * (threshold -18 dB, knee 12, ratio 4, attack 0.003 s, release 0.25 s)
 * -> destination. One 2 s white-noise buffer is generated at the context
 * sample rate and reused. Ramps are at least 0.005 s and never ramp
 * exponentially to exactly zero (0.0001 is used). Classic script;
 * self-registers window.RC; functions only — no WebAudio object is
 * touched at top level, so script order never matters.
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};

  var ctx = null;          /* created lazily on the first user gesture */
  var master = null;
  var noiseBuf = null;
  var muted = false;
  var gestureBound = false;
  var activeSirens = [];
  var lastCrash = -1;
  var crashVoices = 0;
  var hornState = null;
  var lastTrafficHorn = -1;

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  /* Build the master chain and the shared noise buffer on a context. */
  function buildChain(ac) {
    var comp = ac.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.25;
    master = ac.createGain();
    master.gain.value = muted ? 0.0001 : 0.70;
    master.connect(comp);
    comp.connect(ac.destination);
    var len = Math.floor(ac.sampleRate * 2);
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  function ensureCtx() {
    if (ctx) return ctx;
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    buildChain(ctx);
    return ctx;
  }

  /* ---- engine ---- */

  function engine() {
    var e = { r: 0, throttle: null, speed: 0, braking: false, started: false, n: null };

    function build() {
      var out = ctx.createGain(); out.gain.value = 0.0001;
      var eg = ctx.createGain(); eg.gain.value = 0.0001;
      var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 450; lp.Q.value = 0.7;
      var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 30;
      var o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 45;
      var g1 = ctx.createGain(); g1.gain.value = 0.50;
      var o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 90;
      var g2 = ctx.createGain(); g2.gain.value = 0.30;
      var o3 = ctx.createOscillator(); o3.type = 'triangle'; o3.frequency.value = 135;
      var g3 = ctx.createGain(); g3.gain.value = 0.20;
      o1.connect(g1); o2.connect(g2); o3.connect(g3);
      g1.connect(lp); g2.connect(lp); g3.connect(lp);
      var noise = ctx.createBufferSource(); noise.buffer = noiseBuf; noise.loop = true;
      var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 180; bp.Q.value = 0.8;
      var ng = ctx.createGain(); ng.gain.value = 0.0001;
      noise.connect(bp); bp.connect(ng); ng.connect(lp);
      lp.connect(hp); hp.connect(eg); eg.connect(out); out.connect(master);
      var tire = ctx.createBufferSource(); tire.buffer = noiseBuf; tire.loop = true;
      var tlp = ctx.createBiquadFilter(); tlp.type = 'lowpass'; tlp.frequency.value = 250;
      var tg = ctx.createGain(); tg.gain.value = 0.0001;
      tire.connect(tlp); tlp.connect(tg); tg.connect(out);
      var wind = ctx.createBufferSource(); wind.buffer = noiseBuf; wind.loop = true;
      var whp = ctx.createBiquadFilter(); whp.type = 'highpass'; whp.frequency.value = 700;
      var wg = ctx.createGain(); wg.gain.value = 0.0001;
      wind.connect(whp); whp.connect(wg); wg.connect(out);
      return { out: out, eg: eg, lp: lp, o1: o1, o2: o2, o3: o3, bp: bp, ng: ng,
               noise: noise, tire: tire, tg: tg, wind: wind, wg: wg };
    }

    function apply() {
      if (!ctx || !e.n) return;
      var n = e.n, t = ctx.currentTime, r = e.r;
      var f0 = 45 + 155 * r;
      var gain = 0.035 + 0.085 * r;
      var cutoff = 450 + 2400 * r;
      if (e.throttle !== null) {
        gain += 0.025 * e.throttle;
        cutoff += 900 * e.throttle;
        if (e.throttle < 0.05) {
          var rpm = 800 + 5200 * r;
          if (rpm > 2000) gain *= 0.80;      /* closed-throttle overrun */
          if (e.braking) gain *= 0.85;
        }
      }
      cutoff = clamp(cutoff, 450, 4200);
      n.o1.frequency.setTargetAtTime(f0, t, 0.06);
      n.o2.frequency.setTargetAtTime(2 * f0, t, 0.06);
      n.o3.frequency.setTargetAtTime(3 * f0, t, 0.06);
      n.bp.frequency.setTargetAtTime(4 * f0, t, 0.06);
      n.lp.frequency.setTargetAtTime(cutoff, t, 0.06);
      n.ng.gain.setTargetAtTime(Math.max(0.008 + 0.020 * r, 0.0001), t, 0.06);
      n.eg.gain.setTargetAtTime(Math.max(gain, 0.0001), t, 0.05);
      var v = clamp(e.speed / 140, 0, 1);
      n.tg.gain.setTargetAtTime(Math.max(0.018 * v, 0.0001), t, 0.033);
      n.wg.gain.setTargetAtTime(Math.max(0.035 * v * v, 0.0001), t, 0.05);
    }

    return {
      start: function () {
        if (!ctx || e.started) return;
        if (!e.n) e.n = build();
        var t = ctx.currentTime, n = e.n;
        n.o1.start(t); n.o2.start(t); n.o3.start(t);
        n.noise.start(t); n.tire.start(t); n.wind.start(t);
        n.out.gain.cancelScheduledValues(t);
        n.out.gain.setValueAtTime(0.0001, t);
        n.out.gain.exponentialRampToValueAtTime(1, t + 0.25);
        e.started = true;
        apply();
      },
      stop: function () {
        if (!ctx || !e.started || !e.n) return;
        var t = ctx.currentTime, n = e.n;
        n.out.gain.cancelScheduledValues(t);
        n.out.gain.setValueAtTime(Math.max(n.out.gain.value, 0.0001), t);
        n.out.gain.exponentialRampToValueAtTime(0.0001, t + 0.20);
        [n.o1, n.o2, n.o3, n.noise, n.tire, n.wind].forEach(function (s) {
          try { s.stop(t + 0.25); } catch (err) {}
        });
        e.started = false;
        e.n = null;
      },
      setRpm: function (r) { e.r = clamp(r, 0, 1); apply(); },
      setThrottle: function (v) { e.throttle = clamp(v, 0, 1); apply(); },
      setSpeed: function (kmh) { e.speed = Math.max(0, kmh); apply(); },
      setBraking: function (b) { e.braking = !!b; apply(); }
    };
  }

  /* ---- sirens ---- */

  var SIREN_PATTERNS = {
    police: {
      wave: 'triangle', lp: 3200, near: 0.10, cycle: 4.8,
      schedule: function (freq, t0) {
        freq.setValueAtTime(700, t0);
        freq.linearRampToValueAtTime(1400, t0 + 2.4);
        freq.linearRampToValueAtTime(700, t0 + 4.8);
      }
    },
    ambulance: {
      wave: 'square', lp: 2400, near: 0.085, cycle: 1.0,
      schedule: function (freq, t0) {
        freq.setValueAtTime(950, t0);
        freq.linearRampToValueAtTime(950, t0 + 0.485);
        freq.linearRampToValueAtTime(650, t0 + 0.5);
        freq.linearRampToValueAtTime(650, t0 + 0.985);
        freq.linearRampToValueAtTime(950, t0 + 1.0);
      }
    },
    fire: {
      wave: 'sawtooth', lp: 2600, near: 0.080, cycle: 0.7,
      schedule: function (freq, t0, gate) {
        freq.setValueAtTime(1050, t0);
        freq.linearRampToValueAtTime(1750, t0 + 0.25);
        freq.linearRampToValueAtTime(1050, t0 + 0.5);
        gate.setValueAtTime(1, t0 + 0.5);
        gate.linearRampToValueAtTime(0.0001, t0 + 0.52);
        gate.setValueAtTime(0.0001, t0 + 0.68);
        gate.linearRampToValueAtTime(1, t0 + 0.7);
      }
    }
  };

  var SIREN_HORIZON = 600;   /* seconds of pattern scheduled ahead */

  function siren(type, id) {
    var pat = SIREN_PATTERNS[type] || SIREN_PATTERNS.police;
    var h = { n: null, phase: ((id || 0) * 0.37) % 1 };

    function build() {
      var osc = ctx.createOscillator();
      osc.type = pat.wave;
      var gate = ctx.createGain(); gate.gain.value = 1;
      var srcLp = ctx.createBiquadFilter(); srcLp.type = 'lowpass'; srcLp.frequency.value = pat.lp;
      var distLp = ctx.createBiquadFilter(); distLp.type = 'lowpass'; distLp.frequency.value = 8000;
      var gain = ctx.createGain(); gain.gain.value = 0.0001;
      var pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      osc.connect(gate); gate.connect(srcLp); srcLp.connect(distLp); distLp.connect(gain);
      if (pan) { gain.connect(pan); pan.connect(master); } else { gain.connect(master); }

      var t0 = ctx.currentTime + 0.08 + h.phase * pat.cycle;
      var cycles = Math.ceil(SIREN_HORIZON / pat.cycle);
      for (var k = 0; k < cycles; k++) {
        pat.schedule(osc.frequency, t0 + k * pat.cycle, gate.gain);
      }
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(pat.near, t0 + 0.08);
      osc.start(t0);
      return { osc: osc, gate: gate, srcLp: srcLp, distLp: distLp, gain: gain, pan: pan };
    }

    /* The graph is built on the first call once a context exists, so a
       handle created before the first user gesture starts sounding
       after the unlock instead of staying silent or throwing. */
    function ensure() {
      if (!ctx || handle.stopped) return null;
      if (!h.n) {
        h.n = build();
        activeSirens.push(handle);
        /* at most four simultaneous sirens: fade the oldest non-police first */
        while (activeSirens.length > 4) {
          var victim = null;
          for (var j = 0; j < activeSirens.length; j++) {
            if (activeSirens[j].type !== 'police') { victim = activeSirens[j]; break; }
          }
          if (!victim) victim = activeSirens[0];
          victim.stop();
        }
      }
      return h.n;
    }

    var handle = {
      type: type,
      id: id || 0,
      level: pat.near,
      stopped: false,
      setPosition: function (d, relX) {
        var n = ensure();
        if (!n) return;
        var t = ctx.currentTime;
        var att = Math.pow(clamp(1 - (d - 5) / 145, 0, 1), 2);
        handle.level = pat.near * att;
        n.gain.gain.setTargetAtTime(Math.max(handle.level, 0.0001), t, 0.05);
        n.distLp.frequency.setTargetAtTime(8000 + (1200 - 8000) * clamp((d - 5) / 145, 0, 1), t, 0.05);
        if (n.pan) n.pan.pan.setTargetAtTime(clamp((relX || 0) / 30, -1, 1) * 0.8, t, 0.05);
      },
      stop: function () {
        if (handle.stopped) return;
        handle.stopped = true;
        var i = activeSirens.indexOf(handle);
        if (i >= 0) activeSirens.splice(i, 1);
        var n = h.n;
        if (!ctx || !n) return;
        var t = ctx.currentTime;
        n.gain.gain.cancelScheduledValues(t);
        n.gain.gain.setTargetAtTime(0.0001, t, 0.07);       /* ~0.25 s fade-out */
        n.gate.gain.cancelScheduledValues(t);
        n.gate.gain.setTargetAtTime(1, t, 0.02);
        try { n.osc.stop(t + 0.35); } catch (e) {}
        n.osc.onended = function () {
          try { n.osc.disconnect(); n.gate.disconnect(); n.srcLp.disconnect();
                n.distLp.disconnect(); n.gain.disconnect(); if (n.pan) n.pan.disconnect(); } catch (e) {}
        };
      }
    };
    return handle;
  }

  /* ---- crash ---- */

  function crash(intensity) {
    if (!ctx) return;
    var i = intensity === undefined ? 0.5 : clamp(intensity, 0, 1);
    var t = ctx.currentTime;
    if (t - lastCrash < 0.1) return;        /* 100 ms retrigger cooldown */
    if (crashVoices >= 3) return;           /* at most three voices */
    lastCrash = t;
    crashVoices++;

    var dur = 0.18 + 0.35 * i;
    var src = ctx.createBufferSource(); src.buffer = noiseBuf;
    var bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = 500 + 1800 * i; bp.Q.value = 0.7;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.08 + 0.20 * i, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp); bp.connect(g); g.connect(master);
    src.start(t); src.stop(t + dur + 0.05);
    src.onended = function () { crashVoices = Math.max(0, crashVoices - 1); };

    var o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.25);
    var og = ctx.createGain();
    var tdur = 0.30 + 0.20 * i;
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.06 + 0.14 * i, t + 0.005);
    og.gain.exponentialRampToValueAtTime(0.0001, t + tdur);
    o.connect(og); og.connect(master);
    o.start(t); o.stop(t + tdur + 0.05);

    [[310, 0.12], [467, 0.18], [719, 0.25]].forEach(function (row) {
      var mo = ctx.createOscillator(); mo.type = 'triangle'; mo.frequency.value = row[0];
      var mg = ctx.createGain();
      mg.gain.setValueAtTime(0.0001, t);
      mg.gain.exponentialRampToValueAtTime(Math.max(0.025 * i, 0.0001), t + 0.015);
      mg.gain.exponentialRampToValueAtTime(0.0001, t + row[1]);
      mo.connect(mg); mg.connect(master);
      mo.start(t); mo.stop(t + row[1] + 0.05);
    });

    if (i > 0.55) {                          /* heavy impact: second burst */
      var t2 = t + 0.06;
      var src2 = ctx.createBufferSource(); src2.buffer = noiseBuf;
      var bp2 = ctx.createBiquadFilter(); bp2.type = 'bandpass';
      bp2.frequency.value = 500 + 1800 * i; bp2.Q.value = 0.7;
      var g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, t2);
      g2.gain.exponentialRampToValueAtTime((0.08 + 0.20 * i) * 0.4, t2 + 0.005);
      g2.gain.exponentialRampToValueAtTime(0.0001, t2 + dur);
      src2.connect(bp2); bp2.connect(g2); g2.connect(master);
      src2.start(t2); src2.stop(t2 + dur + 0.05);
    }
  }

  /* ---- skid ---- */

  function skid() {
    var h = { n: null, lastActive: -1 };

    function build() {
      var src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      var bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 0.9;
      var g = ctx.createGain(); g.gain.value = 0.0001;
      src.connect(bp); bp.connect(g); g.connect(master);
      src.start();
      return { src: src, bp: bp, g: g };
    }

    return {
      set: function (active, speedKmh, slip) {
        if (!ctx) return;
        if (!h.n) h.n = build();      /* lazy: handle may predate the unlock */
        var n = h.n, t = ctx.currentTime;
        var sp = Math.max(0, speedKmh || 0), sl = Math.max(0, slip || 0);
        n.bp.frequency.setTargetAtTime(900 + 900 * clamp(sp / 120, 0, 1), t, 0.05);
        var on = active && sp > 12 && sl > 0.25;
        if (on) {
          h.lastActive = t;
          var target = Math.min(0.11,
            0.11 * clamp((sp - 12) / 70, 0, 1) * clamp((sl - 0.20) / 0.80, 0, 1));
          n.g.gain.setTargetAtTime(Math.max(target, 0.0001), t, 0.02);
        } else if (t - h.lastActive > 0.15) {
          n.g.gain.setTargetAtTime(0.0001, t, 0.06);
        }
      },
      stop: function () {
        if (!ctx || !h.n) return;
        var n = h.n, t = ctx.currentTime;
        n.g.gain.cancelScheduledValues(t);
        n.g.gain.setTargetAtTime(0.0001, t, 0.06);
        try { n.src.stop(t + 0.3); } catch (e) {}
      }
    };
  }

  /* ---- horn ---- */

  function releaseHorn() {
    if (!ctx || !hornState || hornState.released) return;
    hornState.released = true;
    var st = hornState;
    var t = ctx.currentTime;
    st.g.gain.cancelScheduledValues(t);
    st.g.gain.setValueAtTime(Math.max(st.g.gain.value, 0.0001), t);
    st.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.080);
    setTimeout(function () {
      try { st.o1.stop(); st.o2.stop(); } catch (e) {}
      if (hornState === st) hornState = null;
    }, 120);
  }

  function horn(down) {
    if (!ctx) return;
    var t = ctx.currentTime;
    if (down === false) {
      if (!hornState) return;
      var wait = Math.max(0, 0.12 - (t - hornState.start));   /* minimum 0.12 s */
      setTimeout(releaseHorn, wait * 1000);
      return;
    }
    if (hornState) return;                                     /* no retrigger */
    var o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = 392;
    var o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 494;
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    var g = ctx.createGain();
    var m1 = ctx.createGain(); m1.gain.value = 0.5;
    var m2 = ctx.createGain(); m2.gain.value = 0.5;
    o1.connect(m1); o2.connect(m2); m1.connect(lp); m2.connect(lp); lp.connect(g); g.connect(master);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.12, t + 0.010);
    o1.start(t); o2.start(t);
    hornState = { start: t, o1: o1, o2: o2, g: g, released: false };
    setTimeout(releaseHorn, 1500);                             /* maximum 1.5 s */
    if (down === undefined) setTimeout(releaseHorn, 250);       /* bare call = blast */
  }

  /* ---- traffic horn (other vehicles) ---- */

  function trafficHorn(d, relX, dur) {
    if (!ctx) return;
    var t = ctx.currentTime;
    /* 0.2 s retrigger cooldown on one clock; a fresh (offline) context
       whose clock restarted at or below the last blast still sounds. */
    if (t > lastTrafficHorn && t - lastTrafficHorn < 0.2) return;
    lastTrafficHorn = t;
    var dist = Math.max(0, d || 0);
    var att = Math.pow(clamp(1 - (dist - 5) / 145, 0, 1), 2);
    if (att <= 0) return;                       /* silent at 150 m and beyond */
    var len = clamp(dur === undefined ? 0.4 : dur, 0.25, 0.50);

    var o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = 392;
    var o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = 494;
    var lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    var distLp = ctx.createBiquadFilter(); distLp.type = 'lowpass';
    distLp.frequency.value = 8000 + (1200 - 8000) * clamp((dist - 5) / 145, 0, 1);
    var g = ctx.createGain();
    var pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    var m1 = ctx.createGain(); m1.gain.value = 0.5;
    var m2 = ctx.createGain(); m2.gain.value = 0.5;
    o1.connect(m1); o2.connect(m2); m1.connect(lp); m2.connect(lp);
    lp.connect(distLp); distLp.connect(g);
    if (pan) { g.connect(pan); pan.connect(master); } else { g.connect(master); }

    var peak = Math.max(0.06 * att, 0.0001);     /* half the player horn's 0.12 */
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + 0.010);
    g.gain.setValueAtTime(peak, t + len - 0.080);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    if (pan) pan.pan.setValueAtTime(clamp((relX || 0) / 30, -1, 1) * 0.8, t);
    o1.start(t); o2.start(t);
    o1.stop(t + len + 0.05); o2.stop(t + len + 0.05);
    o1.onended = function () {
      try {
        o1.disconnect(); o2.disconnect(); m1.disconnect(); m2.disconnect();
        lp.disconnect(); distLp.disconnect(); g.disconnect();
        if (pan) pan.disconnect();
      } catch (e) {}
    };
  }

  /* ---- UI click ---- */

  function click() {
    if (!ctx) return;
    var t = ctx.currentTime;
    var o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(1400, t);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.040);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.035, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + 0.09);
    var n = ctx.createBufferSource(); n.buffer = noiseBuf;
    var hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000;
    var ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.010, t + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.010);
    n.connect(hp); hp.connect(ng); ng.connect(master);
    n.start(t); n.stop(t + 0.02);
  }

  /* ---- unlock, mute, diagnostics ---- */

  function unlockOnGesture(onUnlock) {
    if (gestureBound) return;
    gestureBound = true;
    function onGesture(ev) {
      var ac = ensureCtx();
      if (!ac) return;
      var p = ac.state === 'running' ? Promise.resolve() : ac.resume();
      /* one-sample silent unlock probe */
      var b = ac.createBuffer(1, 1, ac.sampleRate);
      var s = ac.createBufferSource();
      s.buffer = b; s.connect(ac.destination); s.start(0);
      p.then(function () {
        var t = ev && ev.target;
        if (t && t.closest && t.closest('button, input, [role="button"]')) click();
        if (typeof onUnlock === 'function') onUnlock();
      });
    }
    ['pointerdown', 'touchstart', 'click', 'keydown'].forEach(function (name) {
      root.addEventListener(name, onGesture, { passive: true });
    });
  }

  function setMuted(m) {
    muted = !!m;
    if (!ctx || !master) return;
    var t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), t);
    master.gain.linearRampToValueAtTime(muted ? 0.0001 : 0.70, t + (muted ? 0.04 : 0.08));
  }

  function attach(ac) {
    ctx = ac;
    activeSirens = [];
    lastCrash = -1;
    crashVoices = 0;
    hornState = null;
    buildChain(ac);
    return api;
  }

  function outputNode() { return master; }
  function contextState() { return ctx ? ctx.state : 'none'; }

  var api = {
    engine: engine,
    siren: siren,
    crash: crash,
    skid: skid,
    horn: horn,
    trafficHorn: trafficHorn,
    click: click,
    unlockOnGesture: unlockOnGesture,
    setMuted: setMuted,
    attach: attach,
    outputNode: outputNode,
    contextState: contextState
  };
  RC.synth = api;
})();
