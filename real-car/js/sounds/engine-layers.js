/* Real Car — engine layers: the parts of a running engine that sit beside
 * the recorded combustion loops (engine-bank.js), each with its own level:
 * the pulses in the exhaust, the knocks and valves in the block, the breath drawn in at
 * the intake and the teeth of the transmission.
 *
 * The sources are textures built here, not tones: exhaust, block and intake
 * hold the same four-cylinder cycles, are started together and always play
 * at one rate, so they keep one crank phase. The filters behind them stand
 * still in pitch while the revs move, which is what makes a pipe or a duct.
 *
 * RC.engineLayers = { ready(ac), create(ac, dest, now), render(kind, rate) }
 * now    { f0: firing Hz, rpm, load: 0..1, overrun: 0..1, speed: m/s,
 *          gain: the engine's own level, tone: 1 for the stock car, parts }
 * ready  call each frame until true: builds the loops, one a call
 * create { sources, nodes, update(now, t), levels }; starts silent
 * render the loop of 'exhaust', 'block', 'intake' or 'driveline' at a sample
 *        rate, as a Float32Array */
window.RC = window.RC || {};
RC.engineLayers = (function () {
  'use strict';

  var FIRING = 80;                  /* Hz the crank loops are built at */
  var MESH = 200;                   /* Hz the gear loop is built at */
  var FIRINGS = 96;                 /* 24 cycles, so no cycle is heard twice running */
  var CYLINDER = [1, 0.82, 0.93, 0.76];
  var NAMES = ['exhaust', 'block', 'intake', 'driveline'];
  var cache = null;                 /* { ac, buffers } */

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function level(id) { return !id ? 0 : /-race$/.test(id) ? 2 : 1; }

  function render(kind, rate) {
    var seed = 7 + NAMES.indexOf(kind);
    function random() {             /* the same engine every time */
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    }
    var seconds = FIRINGS / FIRING, n = Math.round(seconds * rate);
    var out = new Float32Array(n), i, k;
    /* a burst starting at `at` seconds; it wraps, so the loop has no seam */
    function burst(at, length, shape) {
      var from = Math.round(at * rate), count = Math.round(length * rate);
      for (var j = 0; j < count; j++) out[(from + j + n) % n] += shape(j / rate);
    }
    function noise() { return random() * 2 - 1; }
    if (kind === 'exhaust') {
      for (k = 0; k < FIRINGS; k++) {
        var strong = CYLINDER[k % 4] * (0.9 + 0.2 * random());
        /* a broad push of gas under the sharp crack: the low end */
        burst((k + 0.02 * noise()) / FIRING, 0.012, function (t) {
          return strong * (t / 0.0018 * Math.exp(1 - t / 0.0018) + 0.35 * noise() * Math.exp(-t / 0.003) +
            (t < 0.007 ? 1.3 * Math.sin(Math.PI * t / 0.007) : 0));
        });
      }
    } else if (kind === 'block') {
      for (k = 0; k < FIRINGS * 2; k++) {   /* a valve shuts twice a firing */
        var hit = (k % 2 ? 0.6 : 1) * (0.6 + 0.8 * random());
        burst((k + 0.3 + 0.06 * noise()) / (FIRING * 2), 0.003, function (t) {
          return hit * noise() * Math.exp(-t / 0.0005);
        });
      }
    } else if (kind === 'intake') {
      for (k = 0; k < FIRINGS; k++) {
        var draw = 0.85 + 0.15 * CYLINDER[k % 4];
        burst((k + 0.5) / FIRING, 1 / FIRING, function (t) {
          return draw * noise() * (0.25 + Math.sin(Math.PI * t * FIRING));
        });
      }
    } else {
      var grit = 0;
      for (i = 0; i < n; i++) {
        grit += (noise() - grit) * 0.4;
        var tooth = 0.5 + 0.5 * Math.cos(2 * Math.PI * MESH * i / rate);
        out[i] = grit * tooth * tooth * tooth;
      }
    }
    var mean = 0, square = 0;
    for (i = 0; i < n; i++) mean += out[i] / n;
    for (i = 0; i < n; i++) { out[i] -= mean; square += out[i] * out[i] / n; }
    var scale = 0.2 / Math.sqrt(square);
    for (i = 0; i < n; i++) out[i] = clamp(out[i] * scale, -1, 1);
    return out;
  }

  /* builds one loop a call, so no frame pays for all four; true once done */
  function ready(ac) {
    if (!cache || cache.ac !== ac) cache = { ac: ac, buffers: {}, made: 0 };
    if (cache.made < NAMES.length) {
      var name = NAMES[cache.made++], data = render(name, ac.sampleRate);
      var buffer = cache.buffers[name] = ac.createBuffer(1, data.length, ac.sampleRate);
      buffer.getChannelData(0).set(data);
    }
    return cache.made === NAMES.length;
  }

  /* what each layer should be doing at this moment */
  function mix(now) {
    var r = clamp((now.rpm - 800) / 5200, 0, 1), load = now.load, tone = now.tone || 1;
    var free = level(now.parts && now.parts.exhaust);
    var speed = Math.abs(now.speed || 0);
    var crank = clamp(now.f0 / FIRING, 0.1, 6);
    return {
      exhaust: { rate: crank,
        /* a free one keeps talking on the overrun, where a stock one settles */
        gain: (0.55 + 0.45 * load) * (1 - (free ? 0.05 : 0.25) * now.overrun) * (1 + 0.4 * free),
        freq: (420 + 700 * load + 500 * r + 350 * free) * tone },
      block: { rate: crank, gain: 0.05 + 0.1 * r, freq: 2400 },
      thud: { gain: 0.3 + 0.2 * load, freq: 150 * tone },
      intake: { rate: crank,
        gain: (0.04 + 0.7 * load * Math.sqrt(load)) * (0.35 + 0.65 * r),
        freq: (360 + 600 * r) * tone },
      driveline: { rate: clamp(speed * 18 / MESH, 0.1, 4),
        gain: 0.14 * clamp((speed - 1) / 25, 0, 1) * (0.4 + 0.6 * load), freq: 1100 }
    };
  }

  function create(ac, dest, now) {
    while (!ready(ac)) {}
    var loops = cache.buffers, start = mix(now), when = ac.currentTime + 0.02;
    var bus = ac.createGain(), sources = [], nodes = [bus], layers = {}, levels = {};
    bus.gain.value = 1;
    bus.connect(dest);
    NAMES.forEach(function (name) {
      var source = ac.createBufferSource(), gain = ac.createGain(), filter = ac.createBiquadFilter();
      source.buffer = loops[name];
      source.loop = true;
      source.playbackRate.value = start[name].rate;
      filter.type = name === 'exhaust' ? 'lowpass' : 'bandpass';
      filter.frequency.value = start[name].freq;
      filter.Q.value = name === 'exhaust' ? 0.7 : name === 'driveline' ? 2 : 1;
      gain.gain.value = 0.0001;
      var head = source;
      if (name === 'exhaust') {      /* the body of the pipe */
        var pipe = ac.createBiquadFilter();
        pipe.type = 'peaking';
        pipe.frequency.value = 80 * (now.tone || 1);
        pipe.Q.value = 0.9;
        if (pipe.gain) pipe.gain.value = 11;
        head.connect(pipe);
        head = pipe;
        nodes.push(pipe);
      }
      head.connect(filter);
      filter.connect(gain);
      gain.connect(bus);
      source.start(when);
      sources.push(source);
      nodes.push(filter, gain, source);
      layers[name] = { source: source, filter: filter, gain: gain };
    });
    /* the block's own knocks heard through its mass, under the valve ticks */
    var low = ac.createBiquadFilter(), weight = ac.createGain();
    low.type = 'lowpass';
    low.frequency.value = start.thud.freq;
    low.Q.value = 1;
    weight.gain.value = 0.0001;
    layers.block.source.connect(low);
    low.connect(weight);
    weight.connect(bus);
    nodes.push(low, weight);

    function update(state, t) {
      var wanted = mix(state);
      NAMES.forEach(function (name) {
        var l = layers[name], w = wanted[name];
        levels[name] = w.gain * state.gain;
        l.source.playbackRate.setTargetAtTime(w.rate, t, 0.04);
        l.filter.frequency.setTargetAtTime(w.freq, t, 0.06);
        l.gain.gain.setTargetAtTime(Math.max(levels[name], 0.0001), t, 0.05);
      });
      levels.thud = wanted.thud.gain * state.gain;
      low.frequency.setTargetAtTime(wanted.thud.freq, t, 0.06);
      weight.gain.setTargetAtTime(Math.max(levels.thud, 0.0001), t, 0.05);
    }
    update(now, ac.currentTime);

    return { sources: sources, nodes: nodes, update: update, levels: levels, layers: layers };
  }

  return { ready: ready, create: create, render: render };
})();
