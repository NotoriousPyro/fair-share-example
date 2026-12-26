/* Real Car — audio: synthesized WebAudio engine hum, siren, crash, click. */
window.RC = window.RC || {};
RC.audio = (function () {
  'use strict';

  var ctx = null;
  var master = null;
  var engineOsc = null;
  var engineFilter = null;
  var engineGain = null;
  var sirenOsc = null;
  var sirenLfo = null;
  var sirenGain = null;
  var muted = false;

  function init() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);

    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 40;
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 300;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(master);
    engineOsc.start();

    window.addEventListener('pointerdown', function () {
      if (ctx && ctx.state === 'suspended') ctx.resume();
    });
  }

  function engine(rpm) {
    if (!ctx) return;
    var t = ctx.currentTime;
    if (rpm > 0) {
      engineOsc.frequency.setTargetAtTime(32 + rpm * 0.035, t, 0.09);
      engineFilter.frequency.setTargetAtTime(220 + rpm * 0.14, t, 0.12);
      engineGain.gain.setTargetAtTime(0.045, t, 0.12);
    } else {
      engineGain.gain.setTargetAtTime(0, t, 0.2);
    }
  }

  function blip(freq, seconds, volume, type) {
    if (!ctx) return;
    var t = ctx.currentTime;
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = type || 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + seconds + 0.02);
  }

  function click() {
    blip(720, 0.07, 0.06);
  }

  function crash() {
    if (!ctx) return;
    var t = ctx.currentTime;
    var length = Math.floor(ctx.sampleRate * 0.35);
    var buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    var channel = buffer.getChannelData(0);
    for (var i = 0; i < length; i++) {
      channel[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }
    var source = ctx.createBufferSource();
    source.buffer = buffer;
    var filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    var gain = ctx.createGain();
    gain.gain.value = 0.25;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    source.start(t);
  }

  function siren(type) {
    if (!ctx) return;
    if (!type) {
      if (sirenOsc) {
        var osc = sirenOsc;
        var lfo = sirenLfo;
        sirenGain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
        setTimeout(function () {
          try {
            osc.stop();
            lfo.stop();
          } catch (e) { /* already stopped */ }
        }, 400);
        sirenOsc = null;
        sirenLfo = null;
        sirenGain = null;
      }
      return;
    }
    if (sirenOsc) return;
    sirenOsc = ctx.createOscillator();
    sirenOsc.type = 'square';
    sirenOsc.frequency.value = 800;
    sirenLfo = ctx.createOscillator();
    sirenLfo.type = 'square';
    sirenLfo.frequency.value = 0.6;
    var lfoGain = ctx.createGain();
    lfoGain.gain.value = 180;
    sirenLfo.connect(lfoGain);
    lfoGain.connect(sirenOsc.frequency);
    sirenGain = ctx.createGain();
    sirenGain.gain.value = 0;
    sirenOsc.connect(sirenGain);
    sirenGain.connect(master);
    sirenOsc.start();
    sirenLfo.start();
    sirenGain.gain.setTargetAtTime(0.03, ctx.currentTime, 0.1);
  }

  function setMuted(m) {
    muted = !!m;
    if (master) master.gain.value = muted ? 0 : 1;
  }

  function isMuted() {
    return muted;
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
