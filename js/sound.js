/* Toy Trains — sound. Every effect is synthesized with WebAudio, so there
   are no audio files to load. The audio context starts on the first tap or
   key press, as browsers require. The mute setting is kept in the store. */
window.TT = window.TT || {};
TT.sound = (function () {
  'use strict';
  var ctx = null;
  var master = null;
  var muted = false;
  var chugNodes = null;
  var chugRate = 0;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
      return ctx;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch (e) {
      return null;
    }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    return ctx;
  }

  // browsers only allow sound after a gesture from the person using the page
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', ensure);
    document.addEventListener('keydown', ensure);
  }

  function tone(freq, t0, dur, type, vol, glideTo) {
    if (!ctx || muted) return;
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(master);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  function noise(t0, dur, vol, cutoff) {
    if (!ctx || muted) return;
    var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff || 800;
    var g = ctx.createGain();
    g.gain.value = vol || 0.2;
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t0);
  }

  function stopChug() {
    if (!chugNodes) return;
    try {
      chugNodes.osc.stop();
      chugNodes.lfo.stop();
    } catch (e) {}
    chugNodes = null;
    chugRate = 0;
  }

  function chug(on, rate) {
    if (!ctx) return;
    rate = Math.max(1, Math.min(3, rate | 0 || 1));
    if (on && chugNodes && chugRate === rate && !muted) return;
    stopChug();
    if (!on || muted) return;
    var osc = ctx.createOscillator();
    var filter = ctx.createBiquadFilter();
    var gain = ctx.createGain();
    var lfo = ctx.createOscillator();
    var lfoGain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 42 + rate * 14;
    filter.type = 'lowpass';
    filter.frequency.value = 240 + rate * 90;
    gain.gain.value = 0.045;
    lfo.frequency.value = 2.2 + rate * 1.6;
    lfoGain.gain.value = 0.03;
    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    osc.start();
    lfo.start();
    chugNodes = { osc: osc, lfo: lfo };
    chugRate = rate;
  }

  function whistle() {
    if (!ensure() || muted) return;
    var t = ctx.currentTime;
    tone(620, t, 0.18, 'sine', 0.16, 780);
    tone(780, t + 0.16, 0.3, 'sine', 0.14, 620);
  }
  function clunk() {
    if (!ensure() || muted) return;
    var t = ctx.currentTime;
    tone(150, t, 0.12, 'sine', 0.3, 60);
    noise(t, 0.08, 0.12, 500);
  }
  function ding() {
    if (!ensure() || muted) return;
    var t = ctx.currentTime;
    tone(880, t, 0.25, 'sine', 0.18);
    tone(1320, t + 0.02, 0.3, 'sine', 0.1);
  }
  function win() {
    if (!ensure() || muted) return;
    var t = ctx.currentTime;
    [523, 659, 784, 1047].forEach(function (f, i) {
      tone(f, t + i * 0.13, 0.22, 'triangle', 0.18);
    });
  }
  function click() {
    if (!ensure() || muted) return;
    tone(1200, ctx.currentTime, 0.03, 'square', 0.04);
  }

  function setMuted(b) {
    muted = !!b;
    if (TT.store && TT.store.setMuted) TT.store.setMuted(muted);
    if (master) master.gain.value = muted ? 0 : 0.5;
    if (muted) stopChug();
  }
  function isMuted() { return muted; }
  function syncFromStore() {
    muted = !!(TT.store && TT.store.muted && TT.store.muted());
    if (master) master.gain.value = muted ? 0 : 0.5;
  }

  return {
    init: ensure,
    chug: chug, whistle: whistle, clunk: clunk, ding: ding, win: win, click: click,
    setMuted: setMuted, muted: isMuted, syncFromStore: syncFromStore
  };
})();
