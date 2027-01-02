/* Real Car — js/sounds/engine-cycle.js: a four-stroke engine worked out
 * sample by sample. The crank turns at the revs; every cylinder fills,
 * compresses, burns, expands and blows down at its own crank angle. Nothing
 * is recorded or looped, so the note is the firing itself.
 *
 * It runs both inside the audio worklet (engine-worklet.js) and on the page
 * (engine-buffer.js), so it touches neither, and allocates nothing while
 * it runs.
 *
 * RC.engineCycle = { create(rate, pipe), pipe(rate, banks), SPEC }
 * create  an engine:
 *         layout(spec)    changes the motor; the crank keeps its angle
 *         controls(c)     { rpm, load: 0..1, cut: 0..1 fuel off, boost: 0..1,
 *                           exhaust, intake, cams: fitted or not }
 *         receive(msg)    { spec } and/or { controls }, as a host gets them
 *         render(outlet, intake, block, n)  writes n samples of each
 *         fired           firings so far, by cylinder
 *         onFire          if set, (cylinder, bank, sample) at each firing
 * pipe    (banks: one pressure per exhaust bank, muffle Hz, free) -> the
 *         sample at the tail pipe. create() takes another in its place.
 * spec    { fire: crank angle (0..720) at which each cylinder fires,
 *           bank: the exhaust bank of each, compression, diesel,
 *           muffle: Hz the silencer lets through } */
(function (root) {
  'use strict';
  var RC = root.RC = root.RC || {};

  var CYCLE = 720;                  /* crank degrees in four strokes */
  var ROD = 3.2;                    /* connecting rod, in crank throws */
  var EVO = 130, EVC = 370, IVO = 350, IVC = 580;     /* valve windows, degrees */
  var GLIDE = 0.03, PEDAL = 0.02;   /* s the revs and load take to follow */
  var JITTER = 0.07;                /* how unlike one firing is to the next */

  /* a common four, firing 1-3-4-2 into one manifold */
  var SPEC = { fire: [0, 540, 180, 360], bank: [0, 0, 0, 0], compression: 10,
    diesel: false, muffle: 1500 };

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* cylinder volume over the swept volume, by the crank and its rod */
  function volume(deg, compression) {
    var a = deg * Math.PI / 180, s = Math.sin(a);
    var down = (1 - Math.cos(a) + ROD - Math.sqrt(ROD * ROD - s * s)) / 2;
    return 1 / (compression - 1) + down;
  }

  /* 0..1..0 over a valve's window, without a corner at either end */
  function lift(deg, open, shut) {
    if (deg <= open || deg >= shut) return 0;
    var s = Math.sin(Math.PI * (deg - open) / (shut - open));
    return s * s;
  }

  /* what one cylinder does at each degree after it fires, worked out once */
  function tables(compression) {
    var burn = new Float32Array(CYCLE + 1), blow = new Float32Array(CYCLE + 1),
      push = new Float32Array(CYCLE + 1), suck = new Float32Array(CYCLE + 1),
      rise = new Float32Array(CYCLE + 1), tick = new Float32Array(CYCLE + 1);
    var top = volume(0, compression), most = 0, i;
    for (i = 0; i <= CYCLE; i++) {
      var d = i % CYCLE, dv = (volume(d + 1, compression) - volume(d - 1, compression)) / 2 * 100;
      if (d < 180) {
        /* the flame takes about 40 degrees; the gas then expands */
        var burnt = 1 - Math.exp(-5 * Math.pow((d + 8) / 45, 3));
        burn[i] = burnt * Math.pow(top / volume(d, compression), 1.3);
        most = Math.max(most, burn[i]);
      }
      if (d > EVO && d < EVC) {
        /* the exhaust valve cracks open on what is left of the pressure */
        var open = clamp((d - EVO) / 30, 0, 1);
        blow[i] = open * open * (3 - 2 * open) * Math.exp(-(d - EVO) / 45);
        push[i] = Math.max(0, -dv) * lift(d, EVO, EVC);
      }
      suck[i] = Math.max(0, dv) * lift(d, IVO, IVC);
      /* the valves landing on their seats */
      tick[i] = lift(d, EVC - 6, EVC + 2) - lift(d, IVC - 6, IVC + 2);
    }
    for (i = 0; i <= CYCLE; i++) burn[i] /= most;
    for (i = 0; i < CYCLE; i++) rise[i] = Math.max(0, burn[i + 1] - burn[i]) * 12;
    return { burn: burn, blow: blow, push: push, suck: suck, rise: rise, tick: tick };
  }

  /* a one-pole low-pass's share of the new sample */
  function pole(hz, rate) { return 1 - Math.exp(-2 * Math.PI * hz / rate); }

  /* takes the standing pressure out of a signal */
  function blocker(rate) {
    var keep = 1 - pole(25, rate), x1 = 0, y1 = 0;
    return function (x) {
      y1 = keep * (y1 + x - x1);
      x1 = x;
      return y1;
    };
  }

  /* a struck resonance: a band-pass that rings */
  function resonator(hz, q, rate) {
    var w = 2 * Math.PI * hz / rate, alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
    var b = alpha / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - alpha) / a0;
    var x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return function (x) {
      var y = b * (x - x2) - a1 * y1 - a2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      return y;
    };
  }

  /* The simple exhaust: each bank's pulses travel its own runner, part comes
     back off the open end, and the silencer takes the edge off. */
  function pipe(rate, banks) {
    var SECONDS = [0.0042, 0.0053];          /* runner lengths, as travel time */
    var lines = [], at = [], low = [];
    for (var b = 0; b < banks; b++) {
      lines.push(new Float32Array(Math.round(SECONDS[b % 2] * rate)));
      at.push(0);
      low.push(0);
    }
    var back = pole(900, rate), s1 = 0, s2 = 0, dc = blocker(rate), hz = 0, share = 0;
    return function (flow, muffle, free) {
      var sum = 0;
      for (var b = 0; b < lines.length; b++) {
        var line = lines[b], end = line[at[b]];
        low[b] += back * (end - low[b]);
        var wave = flow[b] - 0.45 * low[b];
        line[at[b]] = wave;
        at[b] = (at[b] + 1) % line.length;
        sum += end;
      }
      if (muffle !== hz) { hz = muffle; share = pole(hz, rate); }
      s1 += share * (sum - s1);
      s2 += share * (s1 - s2);
      return dc(s2 + (free ? 0.35 : 0.08) * (sum - s2));
    };
  }

  function create(rate, makePipe) {
    var spec, table, banks, exhaust, last, charge, flow;
    var theta = 0, rpm = 800, load = 0, seed = 22222;
    var want = { rpm: 800, load: 0, cut: 0, boost: 0, exhaust: false, intake: false, cams: false };
    var glide = pole(1 / (2 * Math.PI * GLIDE), rate), pedal = pole(1 / (2 * Math.PI * PEDAL), rate);
    var breath = pole(900, rate), air = 0;
    var intakeDc = blocker(rate), blockDc = blocker(rate);
    var case_ = resonator(190, 3, rate), cover = resonator(2300, 4, rate);
    var engine = { fired: null, onFire: null, layout: layout, controls: controls,
      receive: receive, render: render };

    function random() {                      /* -1..1, the same every run */
      seed = (seed * 16807) % 2147483647;
      return seed / 1073741823.5 - 1;
    }

    function layout(next) {
      spec = next || SPEC;
      var n = spec.fire.length;
      table = tables(spec.compression);
      banks = 1 + Math.max.apply(null, spec.bank);
      exhaust = (makePipe || pipe)(rate, banks);
      flow = new Float32Array(banks);
      last = new Float32Array(n);
      charge = new Float32Array(n);
      engine.fired = new Int32Array(n);
      for (var i = 0; i < n; i++) last[i] = (theta - spec.fire[i] + CYCLE) % CYCLE;
    }

    function controls(c) { for (var k in c) if (k in want) want[k] = c[k]; }

    function receive(msg) {
      if (msg.spec) layout(msg.spec);
      if (msg.controls) controls(msg.controls);
    }

    function render(outlet, intake, block, n) {
      var fire = spec.fire, bank = spec.bank, count = fire.length;
      /* many cylinders share the work of one: no louder, only smoother */
      var share = 2 / Math.sqrt(count);
      var idle = clamp((1600 - want.rpm) / 800, 0, 1);
      var rough = JITTER * (1 + (want.cams ? 3 : 1) * idle);
      var muffle = spec.muffle * (0.6 + 0.9 * want.load) * (want.exhaust ? 1.5 : 1);
      var open = want.intake ? 1.6 : 1;
      for (var s = 0; s < n; s++) {
        rpm += glide * (want.rpm - rpm);
        load += pedal * (want.load - load);
        theta += rpm * 6 / rate;
        if (theta >= CYCLE) theta -= CYCLE;
        /* a petrol engine is throttled; a diesel always draws its fill */
        var manifold = (spec.diesel ? 1 : 0.3 + 0.7 * load) + 0.8 * want.boost;
        var fuel = (spec.diesel ? 0.3 + 0.7 * load : manifold) * (1 - 0.92 * want.cut);
        var drawn = 0, knock = 0, i, b;
        for (b = 0; b < banks; b++) flow[b] = 0;
        for (i = 0; i < count; i++) {
          var a = theta - fire[i];
          if (a < 0) a += CYCLE;
          if (a < last[i] - CYCLE / 2) {             /* top dead centre: spark */
            charge[i] = fuel * (1 + rough * random());
            engine.fired[i]++;
            if (engine.onFire) engine.onFire(i, bank[i], s);
          }
          last[i] = a;
          var d = a | 0, f = a - d;
          /* squeezed gas pushes back and out again even with no fuel */
          var gas = 0.12 * manifold + charge[i];
          flow[bank[i]] += share * (gas * (table.blow[d] + (table.blow[d + 1] - table.blow[d]) * f) +
            (0.06 + 0.12 * manifold) * (table.push[d] + (table.push[d + 1] - table.push[d]) * f));
          drawn += table.suck[d] + (table.suck[d + 1] - table.suck[d]) * f;
          knock += charge[i] * (table.rise[d] + (table.rise[d + 1] - table.rise[d]) * f) *
            (spec.diesel ? 2.5 : 1) +
            0.08 * (table.tick[d] + (table.tick[d + 1] - table.tick[d]) * f);
        }
        /* air through the open valves: its rush is heard only as it moves */
        air += breath * (random() - air);
        var pull = drawn * share * manifold * open;
        var out = exhaust(flow, muffle, want.exhaust) * 1.5;
        var suction = intakeDc(pull * (0.35 + 1.4 * air * (0.2 + load)) * 0.5);
        var body = blockDc(case_(knock) * 2.2 + cover(knock) * 0.9) * share;
        outlet[s] = out / (1 + Math.abs(out));
        intake[s] = suction / (1 + Math.abs(suction));
        block[s] = body / (1 + Math.abs(body));
      }
    }

    layout(SPEC);
    return engine;
  }

  RC.engineCycle = { create: create, pipe: pipe, SPEC: SPEC };
})(typeof window !== 'undefined' ? window : globalThis);
