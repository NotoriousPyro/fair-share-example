/* Real Car — the parts workshop: browse a car's parts by system, see what one
 * would change before paying for it, buy, fit, take off and set up.
 *
 * RC.tuningMenu = {
 *   open(o)     o: { system: 'Engine'|'Turbo'|'Chassis'|'Transmission',
 *                 car() -> { id, name, model, mesh },
 *                 base: { maxSpeed, knots } the stock pull and top speed,
 *                 list, actions, detail: where the choices, what can be done
 *                 with the chosen one and the comparison go,
 *                 onChange }
 *   close(), refresh() (every frame: redraws only after a change), isOpen
 *   propose(fitted, slot, partId or null)  the slot map that would result
 *   figures(car, base, parts, settings)    what such a car does
 * }
 * The figures use what driving uses: js/tuning-engine.js rev by rev,
 * js/tuning-chassis.js, the model's own handling and its weight. */
window.RC = window.RC || {};
RC.tuningMenu = (function () {
  'use strict';

  var SYSTEMS = ['Engine', 'Turbo', 'Chassis', 'Transmission'];
  /* the stock sedan's engine: what a factor of 1 reads as */
  var STOCK_NM = [[1000, 128], [2000, 175], [3000, 192], [4000, 196], [5000, 182], [6500, 142]];
  var WHEEL_R = 0.33;
  var SEDAN_KG = 1400;

  var el = {}, o = null, isOpen = false;
  var system = 'Engine', picked = null, drawn = '';

  /* ---- calculations ---- */

  function lerp(points, x) {
    if (x <= points[0][0]) return points[0][1];
    for (var i = 1; i < points.length; i++) {
      if (x <= points[i][0]) {
        var a = points[i - 1], b = points[i];
        return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
      }
    }
    return points[points.length - 1][1];
  }

  function propose(fitted, slot, partId) {
    var out = {}, k;
    for (k in fitted) out[k] = fitted[k];
    if (partId) out[slot] = partId;
    else delete out[slot];
    /* what stood on the part that went comes off with it */
    var again = true;
    while (again) {
      again = false;
      Object.keys(out).forEach(function (s) {
        var needs = RC.tuningParts.part(out[s]).needs;
        var held = Object.keys(needs).every(function (n) {
          var have = out[n] && RC.tuningParts.part(out[n]);
          return have && have.level >= needs[n];
        });
        if (!held) {
          delete out[s];
          again = true;
        }
      });
    }
    return out;
  }

  /* how this model differs from the sedan, as js/car.js takes it */
  function modelOf(car) {
    var mesh = car.mesh || { name: String(car.model || '').replace('vehicles.', '') };
    var kind = RC.vehicleHandling.of(car.id === 'own' ? null : mesh);
    var own = RC.data.physicsTuning && RC.data.physicsTuning.vehicle;
    var kg = car.id === 'own' || !car.mesh ? (own && own.massKg || SEDAN_KG) : RC.vehicleImpact.massOf(car.mesh);
    var scale = Math.pow(Math.min(1, (own && own.massKg || SEDAN_KG) / kg), 0.25);
    return { kind: kind, kg: kg, scale: scale };
  }

  function figures(car, base, parts, settings) {
    var m = modelOf(car);
    var factors = RC.tuningEngine.curve(parts).map(function (p) { return [p.rpm, p.torque]; });
    var perf = RC.tuningParts.performance(null, parts);
    var chassis = RC.tuningChassis.of(parts, settings);
    var engine = m.kind.accel * m.scale * m.kg / SEDAN_KG;
    var curve = factors.map(function (f) {
      return { rpm: f[0], nm: lerp(STOCK_NM, f[0]) * f[1] * engine };
    });
    var torque = 0, power = 0;
    curve.forEach(function (p) {
      torque = Math.max(torque, p.nm);
      power = Math.max(power, p.nm * p.rpm / 9549);
    });
    /* a full-throttle start through the gears: the limiter, or sooner the
       air and the road (js/tyre-forces.js), end it */
    var box = RC.transmission.of(car.id === 'own' ? null : car.mesh || { name: String(car.model || '').replace('vehicles.', '') },
      parts.transmission);
    var run = RC.transmission.create(), v = 0, t = 0, sprint = null;
    var cap = base.maxSpeed * perf.speed * m.kind.top, dt = 0.02;
    while (v < cap && t < 120) {
      var pull = RC.transmission.step(run, box, dt,
        { road: v, wheel: v, throttle: 1, radius: WHEEL_R });
      var gain = lerp(base.knots, v) * m.kind.accel * m.scale * lerp(factors, run.rpm) * pull -
        0.0009 * m.kind.drag * v * v - 0.14;
      if (gain < 0.005 && !run.shift) break;
      v += gain * dt;
      t += dt;
      if (sprint == null && v >= 100 / 3.6) sprint = t;
    }
    var top = Math.min(v, cap);
    return {
      box: box,
      curve: curve, torque: torque, power: power, top: top * 3.6, sprint: sprint,
      grip: chassis.grip, grass: chassis.grass, response: 1 / chassis.turnIn,
      front: chassis.front, rear: chassis.rear, roll: chassis.roll
    };
  }

  /* ---- the choices and the comparison ---- */

  function add(parent, tag, css, text) {
    var node = document.createElement(tag);
    if (css) node.className = css;
    if (text != null) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  function button(parent, id, text, run, tone, art) {
    var b = add(parent, 'button', tone || 'ws-btn');
    b.id = id;
    b.type = 'button';
    if (art) {
      var ico = add(b, 'span', 'ws-ico');
      ico.innerHTML = art;
    }
    add(b, 'span', 'ws-btn-label', text);
    b.addEventListener('click', function () {
      if (b.blur) b.blur();
      run();
    });
    return b;
  }

  /* one line drawing a slot, on a 32 by 32 field */
  var ART = {
    intake: 'M4 10h10q6 0 6 6v10M4 18h6q2 0 2 2v6M10 28h14',
    filter: 'M5 9h22v14H5zM10 9v14M15 9v14M20 9v14M25 9v14',
    manifold: 'M4 6v8q0 8 12 8t12 6M12 6v8q0 6 8 8M20 6v8M28 6v8q0 6-6 8',
    exhaust: 'M3 12h5l3 5h9M20 12h8v10h-8zM28 17h3',
    ecu: 'M8 8h16v16H8zM12 8V4M20 8V4M12 28v-4M20 28v-4M4 12h4M4 20h4M24 12h4M24 20h4M13 13h6v6h-6z',
    cams: 'M2 16h28M8 16a3 6 0 1 0 .1 0M17 16a3 8 0 1 0 .1 0M25 16a3 5 0 1 0 .1 0',
    pistons: 'M9 5h14v10H9zM9 9h14M16 15v8M16 23a3 3 0 1 0 .1 0',
    balancing: 'M16 4v22M6 9h20M6 9l-4 9h8zM26 9l-4 9h8zM10 28h12',
    turbo: 'M16 6a10 10 0 1 0 10 10h4V6zM16 12a4 4 0 1 0 .1 0',
    stage: 'M5 27v-7h6v7M13 27V13h6v14M21 27V5h6v22M3 27h26',
    intercooler: 'M7 8h18v16H7zM11 8v16M15 8v16M19 8v16M2 12h5M25 20h5',
    tyres: 'M16 3a13 13 0 1 0 .1 0M16 10a6 6 0 1 0 .1 0M16 3v7M16 22v7M3 16h7M22 16h7',
    suspension: 'M16 2v4M9 8l14 4-14 4 14 4-14 4M16 26v4'
  };
  function icon(parent, slot) {
    var span = add(parent, 'span', 'ws-art');
    if (RC.workshopArt) {
      span.innerHTML = RC.workshopArt.part(slot);
      return;
    }
    span.innerHTML = '<svg viewBox="0 0 32 32" width="30" height="30" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">' +
      '<path d="' + (ART[slot] || ART.stage) + '"/></svg>';
  }

  function card(parent, id, slot, name, note, on, run, dim, state) {
    var b = button(parent, id, '', run, 'ws-card' + (on ? ' ws-on' : '') + (dim ? ' ws-dim' : ''));
    icon(b, slot);
    add(b, 'span', 'ws-name', name);
    add(b, 'small', 'ws-state' + (state ? ' ws-' + state : ''), note);
    return b;
  }

  function fmt(f) {
    return [
      ['Power', Math.round(f.power) + ' kW'],
      ['Torque', Math.round(f.torque) + ' Nm'],
      ['Top speed', Math.round(f.top) + ' km/h'],
      ['0\u2013100 km/h', f.sprint == null ? '\u2013' : f.sprint.toFixed(1) + ' s'],
      ['Road grip', Math.round(f.grip * 100) + ' %'],
      ['Grass grip', Math.round(f.grass * 100) + ' %'],
      ['Turn-in', Math.round(f.response * 100) + ' %'],
      ['Ride height', Math.round(f.front * 1000) + ' / ' + Math.round(f.rear * 1000) + ' mm'],
      ['Body roll', Math.round(f.roll * 100) + ' %']
    ];
  }

  function gearing(box) {
    return [
      ['Gears', box.ratios.length],
      ['Final drive', box.final.toFixed(1)],
      ['Gear change', box.shiftTime.toFixed(2) + ' s']
    ];
  }

  function table(columns) {
    var t = add(el.detail, 'table', 'ws-table');
    var head = add(t, 'tr');
    add(head, 'th');
    columns.forEach(function (c) { add(head, 'th', '', c.name).style.color = c.color; });
    var rows = columns.map(function (c) {
      var all = fmt(c.figures);
      return system === 'Transmission' ? gearing(c.figures.box).concat(all.slice(2, 4)) : all;
    });
    rows[0].forEach(function (line, i) {
      var tr = add(t, 'tr');
      add(tr, 'td', '', line[0]);
      columns.forEach(function (c, n) {
        var value = rows[n][i][1];
        /* what the part would change stands out */
        add(tr, 'td', n === 2 && value !== rows[1][i][1] ? 'ws-changed' : '', value);
      });
    });
  }

  function graph(columns) {
    add(el.detail, 'div', 'ws-caption', 'Torque (Nm) by engine speed (rpm)');
    var c = add(el.detail, 'canvas', 'ws-curve');
    c.id = 'tuning-curve';
    c.width = 440;
    c.height = 170;
    var g = c.getContext('2d');
    var most = 50;
    columns.forEach(function (col) { most = Math.max(most, col.figures.torque); });
    most = Math.ceil(most * 1.05 / 50) * 50;
    function x(rpm) { return 34 + (rpm - 1000) / 5500 * 398; }
    function y(nm) { return 150 - nm / most * 142; }
    g.font = '15px sans-serif';
    g.strokeStyle = '#333a44';
    g.fillStyle = '#9aa0a8';
    g.lineWidth = 1;
    for (var nm = 0; nm <= most; nm += 50) {
      g.beginPath(); g.moveTo(34, y(nm)); g.lineTo(432, y(nm)); g.stroke();
      if (nm % 100 === 0) g.fillText(nm, 2, y(nm) + 5);
    }
    for (var rpm = 1000; rpm <= 6000; rpm += 1000) g.fillText(rpm, x(rpm) - 17, 167);
    columns.forEach(function (col, n) {
      g.strokeStyle = col.color;
      g.lineWidth = n === 2 ? 3 : 2;
      g.setLineDash(n === 2 ? [7, 4] : []);
      g.beginPath();
      col.figures.curve.forEach(function (p, i) {
        if (i) g.lineTo(x(p.rpm), y(p.nm));
        else g.moveTo(x(p.rpm), y(p.nm));
      });
      g.stroke();
    });
    g.setLineDash([]);
  }

  function done(r) {
    if (r === false) return;
    o.onChange(r);
    refresh();
  }

  function detail(car, parts) {
    var tp = RC.tuningParts, slot = picked.slot;
    var category = tp.CATEGORIES.filter(function (c) { return c.id === slot; })[0];
    var part = picked.id ? tp.view(car.id).filter(function (p) { return p.id === picked.id; })[0] : null;
    var on = parts[slot], proposed = propose(parts, slot, picked.id);
    var settings = {};
    tp.settings(car.id).forEach(function (s) { settings[s.key] = s.value; });

    var about = add(el.actions, 'div', 'ws-about');
    add(about, 'b', '', part ? part.name : 'Stock ' + category.name.toLowerCase());
    var lost = Object.keys(parts).filter(function (s) { return s !== slot && !proposed[s]; });
    var note = part && part.reason && !part.fitted ? part.reason :
      lost.length ? 'Also takes off: ' + lost.map(function (s) { return tp.part(parts[s]).name; }).join(', ') :
      part ? (part.fitted ? 'Fitted now' : part.owned ? 'You own it: fitting is free' : 'Price $' + part.price) :
      on ? 'Back to stock, free. The part stays yours' : 'Fitted now';
    var why = add(about, 'div', part && part.reason && !part.fitted || lost.length ? 'ws-warn' : '', note);
    why.id = 'tuning-note';
    var label, run, off = false;
    if (part && part.fitted) {
      label = 'Remove';
      run = function () { done(tp.remove(car.id, slot)); };
    } else if (part) {
      var poor = part.cost > RC.save.wallet();
      off = !part.compatible || poor;
      label = part.owned ? 'Fit (owned)' : 'Buy and fit \u2014 $' + part.cost;
      if (poor && part.compatible) why.textContent = 'Need $' + part.cost;
      run = function () {
        var r = tp.fit(car.id, part.id);
        done(r.ok ? r : false);
      };
    } else if (on) {
      label = 'Refit stock';
      run = function () { done(tp.remove(car.id, slot)); };
    }
    if (label) {
      var act = button(el.actions, 'tuning-act', label, off ? function () {} : run, 'ws-btn ws-go');
      act.disabled = off;
    }

    /* what the parts that were never fitted are measured against */
    var columns = [
      { name: 'Stock', color: '#6fa8dc', figures: figures(car, o.base, {}, settings) },
      { name: 'Fitted', color: '#e8e8e8', figures: figures(car, o.base, parts, settings) },
      { name: 'Proposed', color: '#ffd479', figures: figures(car, o.base, proposed, settings) }
    ];
    table(columns);
    graph(columns);
    if (system === 'Chassis') setup(car);
  }

  function setup(car) {
    var list = RC.tuningParts.settings(car.id);
    add(el.detail, 'b', 'ws-sub', 'Set-up');
    if (!list[0].unlocked) {
      add(el.detail, 'div', 'ws-caption', 'Fit a suspension kit to adjust ride height, springs and bars');
      return;
    }
    list.forEach(function (s) {
      var line = add(el.detail, 'div', 'ws-step');
      add(line, 'span', '', s.name);
      function step(way) { done(RC.tuningParts.set(car.id, s.key, s.value + way * s.step)); }
      button(line, 'tuning-less-' + s.key, '\u2212', function () { step(-1); });
      add(line, 'span', 'ws-value', s.stock === 0 ?
        Math.round(s.value * 1000) + ' mm' : Math.round(s.value * 100) + ' %');
      button(line, 'tuning-more-' + s.key, '+', function () { step(1); });
    });
  }

  /* the visit's own picture of what is chosen (js/workshop-session.js) */
  function share(car, parts) {
    if (!RC.workshop) return;
    var settings = {};
    RC.tuningParts.settings(car.id).forEach(function (s) { settings[s.key] = s.value; });
    RC.workshop.set({ car: car, mesh: car.mesh, slot: picked.slot, candidate: picked.id,
      fitted: parts, proposed: propose(parts, picked.slot, picked.id), settings: settings });
  }

  function render() {
    var tp = RC.tuningParts, car = o.car(), parts = tp.fitted(car.id), view = tp.view(car.id);
    var slots = tp.CATEGORIES.filter(function (c) { return c.system === system; });
    if (!picked || !slots.some(function (c) { return c.id === picked.slot; })) {
      picked = { slot: slots[0].id, id: parts[slots[0].id] || null };
    }
    var listAt = el.list.scrollLeft, slotsAt = el.slots ? el.slots.scrollLeft : 0;
    var detailAt = el.detail.scrollTop;
    el.list.textContent = '';
    el.actions.textContent = '';
    el.detail.textContent = '';
    el.slots = add(el.list, 'div', 'ws-row');
    var choices = add(el.list, 'div', 'ws-row');
    function choose(slot, id) {
      return function () {
        picked = { slot: slot, id: id };
        el.detail.scrollTop = 0;
        refresh();
      };
    }
    slots.forEach(function (c) {
      button(el.slots, 'tuning-slot-' + c.id, c.name, choose(c.id, parts[c.id] || null),
        'ws-chip' + (c.id === picked.slot ? ' ws-on' : ''),
        RC.workshopArt ? RC.workshopArt.part(c.id) : null);
    });
    card(choices, 'tuning-part-stock-' + picked.slot, 'stock', 'Stock',
      parts[picked.slot] ? 'Free' : 'Fitted', picked.id === null, choose(picked.slot, null),
      false, parts[picked.slot] && picked.id === null ? 'fitted' : '');
    var offered = view.filter(function (p) { return p.slot === picked.slot; });
    /* what fits this car comes first */
    offered.sort(function (a, b) { return b.compatible - a.compatible; });
    offered.forEach(function (p) {
      var note = p.fitted ? 'Fitted' : !p.compatible ? (p.slot === 'transmission' ? p.reason : 'Needs other parts') :
        p.owned ? 'Owned' : '$' + p.price;
      var state = p.fitted ? 'fitted' : !p.compatible ? 'warn' : p.owned ? 'owned' : 'price';
      card(choices, 'tuning-part-' + p.id, p.slot, p.name, note, picked.id === p.id,
        choose(p.slot, p.id), !p.compatible, state);
    });
    share(car, parts);
    detail(car, parts);
    el.choices = choices;
    el.slots.scrollLeft = slotsAt;
    el.detail.scrollTop = detailAt;
    el.list.scrollLeft = listAt;
  }

  function stamp() {
    var car = o.car();
    return JSON.stringify([car.id, !!car.mesh, system, picked, RC.save.wallet(),
      RC.tuningParts.fitted(car.id), RC.tuningParts.settings(car.id)]);
  }

  function refresh() {
    if (!isOpen) return;
    if (stamp() === drawn) return;
    render();
    drawn = stamp();
  }

  /* one system's parts, into the hosts the garage's view gives */
  function open(options) {
    o = options;
    el = { list: o.list, actions: o.actions, detail: o.detail };
    system = o.system;
    isOpen = true;
    picked = null;
    drawn = '';
    el.detail.scrollTop = 0;
    refresh();
  }

  function close() {
    if (isOpen) {
      el.list.textContent = '';
      el.actions.textContent = '';
      el.detail.textContent = '';
    }
    isOpen = false;
  }

  return {
    open: open, close: close, refresh: refresh, propose: propose, figures: figures,
    get isOpen() { return isOpen; }
  };
})();
