/* Pet Care — pet page: weight over time, notes, and what the vet said.
 * Classic script; defines PC.pets. Render into a given container and
 * read state only through PC.store/PC.plan — never localStorage directly.
 *
 *   PC.pets.render(el, petId) — builds the whole pet page into el:
 *     - header: the pet's emoji and name
 *     - weight: dots joined by a line rising over time (small canvas),
 *       an add form (date + kg) and the list of past entries
 *     - notes: add form + list of note cards, newest first
 *     - vet sayings: own box, add form + list, newest first
 *   Every add goes through PC.store (which saves) and then re-renders.
 *
 * Styling is injected here (scoped, id 'pc-pets-style') because this
 * part ships js/pets.js only; the classes are all prefixed pc-pets-.
 * Clumsy input never crashes: empty notes are ignored, a weight needs
 * a real date and a kg number above 0, and a pet id that does not
 * exist shows a friendly line instead of throwing.
 */
(function () {
  'use strict';

  window.PC = window.PC || {};
  PC.pets = PC.pets || {};

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function button(label, className) {
    var b = el('button', className, label);
    b.type = 'button';
    return b;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* Local 'YYYY-MM-DD' for a Date. */
  function dayString(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /* 'YYYY-MM-DD HH:MM' local for an ISO timestamp; '' when unparseable. */
  function whenString(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return dayString(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function todayString() { return dayString(new Date()); }

  function ensureStyle() {
    if (document.getElementById('pc-pets-style')) return;
    var style = el('style');
    style.id = 'pc-pets-style';
    style.textContent =
      '.pc-pets-head { display: flex; align-items: center; gap: 12px; margin: 4px 0 14px; }' +
      '.pc-pets-emoji { font-size: 44px; line-height: 1; }' +
      '.pc-pets-name { font-size: 24px; font-weight: bold; }' +
      '.pc-pets-section { background: #ffffff; border-radius: 14px; padding: 14px; margin: 0 0 14px; box-shadow: 0 1px 4px rgba(0,0,0,.08); }' +
      '.pc-pets-section h3 { margin: 0 0 10px; font-size: 18px; }' +
      '.pc-pets-vet { background: #e8f4ff; }' +
      '.pc-pets-chart { display: block; width: 100%; height: 180px; }' +
      '.pc-pets-empty { color: #777; margin: 6px 0; }' +
      '.pc-pets-form { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 10px 0; }' +
      '.pc-pets-form input { font-size: 16px; padding: 10px; border: 2px solid #ccc; border-radius: 10px; min-height: 44px; box-sizing: border-box; }' +
      '.pc-pets-form input[type="text"] { flex: 1 1 160px; }' +
      '.pc-pets-form button { font-size: 16px; padding: 10px 18px; min-height: 44px; border: none; border-radius: 10px; background: #7c4dff; color: #fff; cursor: pointer; }' +
      '.pc-pets-hint { color: #c62828; font-size: 14px; width: 100%; }' +
      '.pc-pets-list { list-style: none; margin: 0; padding: 0; }' +
      '.pc-pets-list li { background: #f4f1ff; border-radius: 10px; padding: 10px 12px; margin: 0 0 8px; }' +
      '.pc-pets-vet .pc-pets-list li { background: #ffffff; }' +
      '.pc-pets-when { display: block; color: #777; font-size: 13px; margin-top: 4px; }' +
      '.pc-pets-kg { font-weight: bold; }';
    document.head.appendChild(style);
  }

  /* ---- weight chart ----
   * Dots joined by a line, oldest left. x is spread evenly over the
   * entries (sorted by date), y is scaled to the kg range with a
   * margin, so a rising series rises. One entry draws a single dot;
   * equal kg values draw a flat line through the middle. The bitmap
   * matches the canvas's displayed width in device pixels, and the
   * chart redraws when the window resizes (phone rotation). */
  function drawChart(canvas, entries) {
    var dpr = window.devicePixelRatio || 1;
    /* the canvas's own layout width (CSS width:100% of the content
     * box) — the parent's clientWidth includes its padding and would
     * make the bitmap wider than what is displayed */
    var w = canvas.clientWidth;
    if (!w && canvas.parentNode) {
      var cs = window.getComputedStyle(canvas.parentNode);
      w = canvas.parentNode.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    }
    if (!w) w = 600;
    var h = 180;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    var padL = 30, padR = 16, padT = 24, padB = 26;
    var kgs = entries.map(function (e) { return e.kg; });
    var lo = Math.min.apply(null, kgs);
    var hi = Math.max.apply(null, kgs);
    if (hi - lo < 0.5) { lo -= 0.25; hi += 0.25; }
    var span = hi - lo;
    lo -= span * 0.15; hi += span * 0.15;

    function xAt(i) {
      if (entries.length === 1) return (padL + (w - padR)) / 2;
      return padL + (i * (w - padL - padR)) / (entries.length - 1);
    }
    function yAt(kg) {
      return padT + (1 - (kg - lo) / (hi - lo)) * (h - padT - padB);
    }

    /* baseline */
    ctx.strokeStyle = '#e0e0e0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, h - padB + 6);
    ctx.lineTo(w - padR, h - padB + 6);
    ctx.stroke();

    /* the line */
    if (entries.length > 1) {
      ctx.strokeStyle = '#7c4dff';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      entries.forEach(function (e, i) {
        if (i === 0) ctx.moveTo(xAt(i), yAt(e.kg));
        else ctx.lineTo(xAt(i), yAt(e.kg));
      });
      ctx.stroke();
    }

    /* the dots, with kg labels when they fit */
    var labelEvery = entries.length > 8 ? 0 : 1;
    entries.forEach(function (e, i) {
      var x = xAt(i), y = yAt(e.kg);
      ctx.fillStyle = '#ff7043';
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      if (labelEvery) {
        ctx.fillStyle = '#555';
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(String(e.kg), x, Math.max(y - 12, 12));
      }
    });

    /* date labels under the first and last dot (a single dot gets its
       date centred under it) */
    ctx.fillStyle = '#777';
    ctx.font = '11px sans-serif';
    if (entries.length === 1) {
      ctx.textAlign = 'center';
      ctx.fillText(entries[0].date, xAt(0), h - 8);
    } else {
      ctx.textAlign = 'left';
      ctx.fillText(entries[0].date, padL, h - 8);
      ctx.textAlign = 'right';
      ctx.fillText(entries[entries.length - 1].date, w - padR, h - 8);
    }
  }

  /* Redraw the charts when the window resizes (phone rotation): the
   * canvas follows the layout via CSS, so the bitmap must follow. */
  var liveJobs = [];
  var resizeBound = false;
  function bindResize() {
    if (resizeBound) return;
    resizeBound = true;
    window.addEventListener('resize', function () {
      liveJobs = liveJobs.filter(function (j) { return document.contains(j.canvas); });
      liveJobs.forEach(function (j) { drawChart(j.canvas, j.entries); });
    });
  }

  function weightSection(petId, rerender, jobs) {
    var section = el('section', 'pc-pets-section');
    section.appendChild(el('h3', null, 'Weight'));

    var entries = (PC.store.weights(petId) || []).slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    });

    if (entries.length) {
      var canvas = el('canvas', 'pc-pets-chart');
      section.appendChild(canvas);
      /* drawn by render() once the section is inside the document, so
         clientWidth is real */
      jobs.push({ canvas: canvas, entries: entries });
    } else {
      section.appendChild(el('p', 'pc-pets-empty', 'No weights yet — add the first one below.'));
    }

    var form = el('div', 'pc-pets-form');
    var dateInput = el('input');
    dateInput.type = 'date';
    dateInput.value = todayString();
    dateInput.setAttribute('aria-label', 'Date');
    var kgInput = el('input');
    kgInput.type = 'number';
    kgInput.step = '0.1';
    kgInput.min = '0';
    kgInput.placeholder = 'kg';
    kgInput.setAttribute('aria-label', 'Weight in kg');
    kgInput.style.width = '90px';
    var addBtn = button('Add weight', 'pc-pets-add');
    var hint = el('span', 'pc-pets-hint');
    form.appendChild(dateInput);
    form.appendChild(kgInput);
    form.appendChild(addBtn);
    form.appendChild(hint);
    addBtn.addEventListener('click', function () {
      var kg = parseFloat(kgInput.value);
      if (!dateInput.value || isNaN(kg) || kg <= 0) {
        hint.textContent = 'Pick a date and a kg number above 0.';
        return;
      }
      hint.textContent = '';
      PC.store.addWeight(petId, dateInput.value, Math.round(kg * 100) / 100);
      rerender();
    });
    section.appendChild(form);

    if (entries.length) {
      var list = el('ul', 'pc-pets-list');
      entries.slice().reverse().forEach(function (e) {
        var li = el('li');
        li.appendChild(el('span', 'pc-pets-kg', e.kg + ' kg'));
        li.appendChild(el('span', 'pc-pets-when', e.date));
        list.appendChild(li);
      });
      section.appendChild(list);
    }
    return section;
  }

  /* ---- notes and vet sayings (same shape, vet gets its own box) ---- */

  function textSection(petId, opts, rerender) {
    var section = el('section', 'pc-pets-section' + (opts.vet ? ' pc-pets-vet' : ''));
    section.appendChild(el('h3', null, opts.title));

    var entries = (opts.list(petId) || []).slice().sort(function (a, b) {
      return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; /* newest first */
    });

    var form = el('div', 'pc-pets-form');
    var input = el('input');
    input.type = 'text';
    input.placeholder = opts.placeholder;
    input.setAttribute('aria-label', opts.placeholder);
    var addBtn = button(opts.addLabel, 'pc-pets-add');
    form.appendChild(input);
    form.appendChild(addBtn);
    addBtn.addEventListener('click', function () {
      var text = input.value.trim();
      if (!text) return;
      opts.add(petId, text);
      rerender();
    });
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') addBtn.click();
    });
    section.appendChild(form);

    if (entries.length) {
      var list = el('ul', 'pc-pets-list');
      entries.forEach(function (e) {
        var li = el('li');
        li.appendChild(el('span', null, e.text));
        li.appendChild(el('span', 'pc-pets-when', whenString(e.at)));
        list.appendChild(li);
      });
      section.appendChild(list);
    } else {
      section.appendChild(el('p', 'pc-pets-empty', opts.emptyText));
    }
    return section;
  }

  /* ---- the page ---- */

  PC.pets.render = function (container, petId) {
    ensureStyle();
    container.innerHTML = '';

    var pets = PC.store.pets() || [];
    var pet = null;
    for (var i = 0; i < pets.length; i++) if (pets[i].id === petId) pet = pets[i];
    if (!pet) {
      var gone = el('section', 'pc-pets-section');
      gone.appendChild(el('p', 'pc-pets-empty', 'This pet is not in the family list any more.'));
      container.appendChild(gone);
      return;
    }

    function rerender() { PC.pets.render(container, petId); }

    var head = el('div', 'pc-pets-head');
    head.appendChild(el('span', 'pc-pets-emoji', pet.emoji || '🐾'));
    head.appendChild(el('span', 'pc-pets-name', pet.name));
    container.appendChild(head);

    var jobs = [];
    container.appendChild(weightSection(petId, rerender, jobs));
    container.appendChild(textSection(petId, {
      title: 'Notes',
      placeholder: 'Write a note…',
      addLabel: 'Add note',
      emptyText: 'No notes yet.',
      list: function (id) { return PC.store.notes(id); },
      add: function (id, text) { PC.store.addNote(id, text); }
    }, rerender));
    container.appendChild(textSection(petId, {
      title: 'What the vet said',
      placeholder: 'What did the vet say?',
      addLabel: 'Add vet saying',
      emptyText: 'Nothing from the vet yet.',
      vet: true,
      list: function (id) { return PC.store.vet(id); },
      add: function (id, text) { PC.store.addVet(id, text); }
    }, rerender));

    /* draw the charts now that the sections are inside the container;
       when the container itself is not in the document yet, wait a tick */
    function drawAll() {
      jobs.forEach(function (j) { drawChart(j.canvas, j.entries); });
      liveJobs = jobs.slice();
      bindResize();
    }
    if (document.contains(container)) drawAll();
    else setTimeout(drawAll, 0);
  };
})();
