/* Real Car — js/sounds/engine-bank.js: recorded engine loops, crossfaded by
 * revs and load.
 *
 * RC.engineBank = { load(ac, set), buffers(ac, set), player(ac, loops, dest),
 *   weights(hz, list), firing(rpm) }
 *
 * load     fetches assets/audio/engines/<set>/loops.js once and decodes its
 *          WAVs; nothing waits for it.
 * buffers  { name: { buffer, hz } } once every loop of the set is decoded for
 *          this context, else null.
 * player   starts any set of loops silent on dest. { set(hz, load, level, t),
 *          sources, nodes, weights }. Names: idle, low, mid, high pull; idle,
 *          low, coastLow, coastHigh are heard on the overrun. A layer on its
 *          own may leave names out.
 * weights  equal-power shares of the two loops in list (ascending hz) either
 *          side of hz.
 * Classic script, self-registers on window.RC; WebAudio only inside calls. */
window.RC = window.RC || {};
RC.engineBank = (function () {
  'use strict';

  var PULL = ['idle', 'low', 'mid', 'high'];
  var COAST = ['idle', 'low', 'coastLow', 'coastHigh'];
  var asked = {};           /* set: its script has been asked for */
  var decoded = {};         /* set: { ac, loops, left } */

  /* a four-cylinder four-stroke fires twice a revolution */
  function firing(rpm) { return rpm / 30; }

  function bytes(text) {
    var raw = atob(text), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out.buffer;
  }

  function decode(ac, set) {
    var packed = RC.engineLoops && RC.engineLoops[set];
    if (!packed || decoded[set] && decoded[set].ac === ac) return;
    var names = Object.keys(packed);
    var job = decoded[set] = { ac: ac, loops: {}, left: names.length };
    names.forEach(function (name) {
      /* one at a turn, so that no frame pays for all of them */
      setTimeout(function () {
        ac.decodeAudioData(bytes(packed[name].wav), function (buffer) {
          job.loops[name] = { buffer: buffer, hz: packed[name].hz };
          job.left--;
        }, function () {});
      }, 0);
    });
  }

  function load(ac, set) {
    set = set || 'stock';
    if (!ac || !ac.decodeAudioData) return;
    if (RC.engineLoops && RC.engineLoops[set]) return decode(ac, set);
    if (asked[set] || typeof document === 'undefined' || !document.createElement) return;
    asked[set] = true;
    var script = document.createElement('script');
    script.src = 'assets/audio/engines/' + set + '/loops.js';
    script.onload = function () { decode(ac, set); };
    script.onerror = function () { asked[set] = false; script.remove(); };
    (document.head || document.body).appendChild(script);
  }

  function buffers(ac, set) {
    var job = decoded[set || 'stock'];
    if (!job || job.ac !== ac) { load(ac, set); return null; }
    return job.left ? null : job.loops;
  }

  function weights(hz, list) {
    var out = list.map(function () { return 0; });
    var i = 0;
    while (i < list.length - 1 && hz >= list[i + 1]) i++;
    if (hz <= list[0] || i === list.length - 1) { out[i] = 1; return out; }
    var k = Math.log(hz / list[i]) / Math.log(list[i + 1] / list[i]);
    out[i] = Math.cos(k * Math.PI / 2);
    out[i + 1] = Math.sin(k * Math.PI / 2);
    return out;
  }

  function player(ac, loops, dest) {
    var pull = ac.createGain(), coast = ac.createGain(), dull = ac.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = 1600;       /* a shut throttle takes the edge off */
    pull.gain.value = coast.gain.value = 0.0001;
    pull.connect(dest);
    coast.connect(dull);
    dull.connect(dest);
    var sources = [], nodes = [pull, coast, dull], layers = {}, now = {};
    Object.keys(loops).forEach(function (name) {
      var source = ac.createBufferSource();
      source.buffer = loops[name].buffer;
      source.loop = true;
      var layer = layers[name] = { source: source, hz: loops[name].hz, into: [] };
      [[PULL, pull], [COAST, coast]].forEach(function (bus) {
        if (bus[0].indexOf(name) < 0) return;
        var gain = ac.createGain();
        gain.gain.value = 0.0001;
        source.connect(gain);
        gain.connect(bus[1]);
        layer.into.push({ names: bus[0], gain: gain });
        nodes.push(gain);
      });
      source.start(ac.currentTime);
      sources.push(source);
      nodes.push(source);
    });

    function share(names, hz) {
      var have = names.filter(function (n) { return layers[n]; });
      var w = weights(hz, have.map(function (n) { return layers[n].hz; })), out = {};
      have.forEach(function (n, i) { out[n] = w[i]; });
      return out;
    }

    function set(hz, load, level, t) {
      var shares = [share(PULL, hz), share(COAST, hz)];
      pull.gain.setTargetAtTime(Math.max(level * load, 0.0001), t, 0.05);
      coast.gain.setTargetAtTime(Math.max(level * (1 - load), 0.0001), t, 0.05);
      Object.keys(layers).forEach(function (name) {
        var layer = layers[name];
        layer.source.playbackRate.setTargetAtTime(Math.max(0.25, Math.min(4, hz / layer.hz)), t, 0.04);
        layer.into.forEach(function (to) {
          var w = shares[to.names === PULL ? 0 : 1][name] || 0;
          to.gain.gain.setTargetAtTime(Math.max(w, 0.0001), t, 0.05);
        });
      });
      now.pull = shares[0];
      now.coast = shares[1];
      now.load = load;
      now.level = level;
    }

    return { set: set, sources: sources, nodes: nodes, weights: now };
  }

  return { load: load, buffers: buffers, player: player, weights: weights, firing: firing };
})();
