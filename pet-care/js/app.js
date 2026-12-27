/* Pet Care page. Talks only to window.PC (js/store.js + js/plan.js for
 * state and date math, js/pets.js + js/week.js for the pet pages and
 * week bars). Classic script, no modules. */
(function () {
  'use strict';

  var UI_KEY = 'pet-care-ui';

  var TABS = [
    { id: 'today', name: 'Today' },
    { id: 'coming', name: 'Coming up' },
    { id: 'pets', name: 'Pets' },
    { id: 'week', name: 'Week' },
    { id: 'setup', name: 'Setup' }
  ];
  var KINDS = [
    { id: 'food', name: 'Food', icon: '\uD83C\uDF56' },
    { id: 'walk', name: 'Walk', icon: '\uD83E\uDDAE' },
    { id: 'medicine', name: 'Medicine', icon: '\uD83D\uDC8A' },
    { id: 'cleaning', name: 'Cleaning', icon: '\uD83E\uDDF9' },
    { id: 'other', name: 'Other', icon: '\uD83D\uDCCC' }
  ];
  var FREQUENCIES = [
    { v: '1', name: 'Every day' },
    { v: '2', name: 'Every 2 days' },
    { v: '3', name: 'Every 3 days' },
    { v: '7', name: 'Every week' },
    { v: '14', name: 'Every 2 weeks' },
    { v: '30', name: 'Every month' },
    { v: 'custom', name: 'Custom number of days' }
  ];
  var FACES = ['\uD83D\uDC69', '\uD83D\uDC68', '\uD83D\uDC67', '\uD83D\uDC66', '\uD83D\uDC75', '\uD83D\uDC74',
    '\uD83E\uDDD1', '\uD83D\uDC69\u200D\uD83E\uDDB0', '\uD83D\uDC68\u200D\uD83E\uDDB1', '\uD83D\uDC71\u200D\u2640\uFE0F',
    '\uD83D\uDC71\u200D\u2642\uFE0F', '\uD83E\uDDD2'];
  var PET_EMOJIS = ['\uD83D\uDC36', '\uD83D\uDC31', '\uD83D\uDC30', '\uD83D\uDC39', '\uD83D\uDC26', '\uD83D\uDC20',
    '\uD83D\uDC22', '\uD83E\uDD9C', '\uD83E\uDD8E', '\uD83D\uDC0D', '\uD83D\uDC15', '\uD83D\uDC08'];
  var PET_COLORS = [
    { bg: '#e3f2fd', border: '#1e88e5' },
    { bg: '#f3e5f5', border: '#8e24aa' },
    { bg: '#e8f5e9', border: '#43a047' },
    { bg: '#fff3e0', border: '#fb8c00' },
    { bg: '#fce4ec', border: '#d81b60' },
    { bg: '#e0f7fa', border: '#00acc1' }
  ];

  var tabsBar = document.getElementById('tabs');
  var content = document.getElementById('content');
  var overlay = document.getElementById('overlay');

  function loadUI() {
    try {
      var raw = localStorage.getItem(UI_KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        if (saved && typeof saved === 'object' && saved.tab) return { tab: saved.tab };
      }
    } catch (e) {}
    return { tab: null };
  }

  var ui = loadUI();
  var facesFor = null;   // needId while the faces overlay is open
  var petPage = null;    // petId while a pet page is open
  var undoMsg = null;    // says what the last Undo removed
  var confirmDelete = null; // {type, id} while a delete awaits its 2nd tap
  var formError = null;
  var form = {
    memberName: '', memberFace: FACES[0],
    petName: '', petEmoji: PET_EMOJIS[0],
    needPet: '', needKind: 'food', needLabel: '', needFreq: '1', needCustom: '',
    needNextDue: ''
  };

  function saveUI() {
    try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) {}
  }

  /* ---- small helpers ---- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function button(label, className, id, action) {
    var b = el('button', className, label);
    b.type = 'button';
    if (id) b.id = id;
    if (action) b.setAttribute('data-action', action);
    return b;
  }

  function findById(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function kindOf(id) {
    return findById(KINDS, id) || KINDS[KINDS.length - 1];
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function dateStr(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function todayStr() { return dateStr(new Date()); }

  function localDateOf(iso) { return dateStr(new Date(iso)); }

  function timeWord(iso) {
    var d = new Date(iso);
    var diff = Date.now() - d.getTime();
    if (diff >= 0 && diff < 60000) return 'just now';
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function whenWord(daysUntil) {
    if (daysUntil < 0) {
      var n = -daysUntil;
      return n === 1 ? '1 day overdue' : n + ' days overdue';
    }
    if (daysUntil === 0) return 'due today';
    if (daysUntil === 1) return 'tomorrow';
    return 'in ' + daysUntil + ' days';
  }

  function everyWord(n) {
    if (n === 1) return 'Every day';
    if (n === 7) return 'Every week';
    if (n === 14) return 'Every 2 weeks';
    if (n === 30) return 'Every month';
    return 'Every ' + n + ' days';
  }

  var DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

  function dateLine() {
    var d = new Date();
    return DAY_NAMES[d.getDay()] + ' ' + d.getDate() + ' ' + MONTH_NAMES[d.getMonth()];
  }

  function labeled(text, input) {
    var lab = el('label', 'field');
    lab.appendChild(el('span', 'field-label', text));
    lab.appendChild(input);
    return lab;
  }

  /* Two-tap delete: first tap says Delete, second says Sure? and removes. */
  function deleteButton(type, id) {
    var armed = confirmDelete && confirmDelete.type === type && confirmDelete.id === id;
    var b = button(armed ? 'Sure?' : 'Delete',
      'btn small remove-btn' + (armed ? ' armed' : ''), null, 'delete');
    b.setAttribute('data-kind', type);
    b.setAttribute('data-id', id);
    return b;
  }

  function namedRow(emoji, name, type, id) {
    var row = el('div', 'need-row');
    row.appendChild(el('span', 'job-icon', emoji));
    var main = el('div', 'job-main');
    main.appendChild(el('div', 'job-label', name));
    row.appendChild(main);
    row.appendChild(deleteButton(type, id));
    return row;
  }

  /* ---- tabs ---- */

  function renderTabs() {
    tabsBar.innerHTML = '';
    TABS.forEach(function (t) {
      var b = button(t.name, 'tab tab-' + t.id + (ui.tab === t.id ? ' active' : ''), 'tab-' + t.id, 'tab');
      b.setAttribute('data-tab', t.id);
      tabsBar.appendChild(b);
    });
  }

  /* ---- Today ---- */

  function renderToday() {
    var state = PC.store.get();
    var today = todayStr();
    var dueMap = {};
    PC.plan.dueList(state, today).forEach(function (d) { dueMap[d.need.id] = d.daysOverdue; });
    var doneToday = {};
    PC.store.completions().forEach(function (c) {
      if (localDateOf(c.at) !== today) return;
      if (!doneToday[c.needId] || c.at > doneToday[c.needId].at) doneToday[c.needId] = c;
    });

    content.appendChild(el('p', 'today-date', dateLine()));

    var bar = el('div', 'undo-bar');
    var last = PC.plan.lastCompletion(state);
    var undoBtn = button(undoLabel(last, state), 'btn undo-btn', 'undo-btn', 'undo');
    if (!last) undoBtn.disabled = true;
    bar.appendChild(undoBtn);
    if (undoMsg) bar.appendChild(el('span', 'undo-msg', undoMsg));
    content.appendChild(bar);

    if (!state.pets.length) {
      content.appendChild(el('p', 'muted', 'No pets yet. Add your pets and their jobs in Setup.'));
      var go = button('Go to Setup', 'btn', null, 'tab');
      go.setAttribute('data-tab', 'setup');
      content.appendChild(go);
      return;
    }

    state.pets.forEach(function (pet, i) {
      var colors = PET_COLORS[i % PET_COLORS.length];
      var card = el('section', 'pet-card');
      card.style.background = colors.bg;
      card.style.borderColor = colors.border;
      var head = el('h2', 'pet-head');
      head.appendChild(el('span', 'pet-emoji', pet.emoji));
      head.appendChild(el('span', 'pet-name', pet.name));
      card.appendChild(head);

      var needs = PC.store.needs(pet.id);
      var shown = 0;
      var open = 0;
      needs.forEach(function (need) {
        var kind = kindOf(need.kind);
        if (doneToday[need.id]) {
          shown++;
          var c = doneToday[need.id];
          var member = findById(state.members, c.memberId);
          var row = el('div', 'job done');
          row.appendChild(el('span', 'job-icon', kind.icon));
          var main = el('div', 'job-main');
          main.appendChild(el('div', 'job-label', need.label));
          main.appendChild(el('div', 'job-who',
            (member ? member.name : 'Someone') + ' \u00b7 ' + timeWord(c.at)));
          row.appendChild(main);
          card.appendChild(row);
        } else if (dueMap[need.id] !== undefined) {
          shown++;
          open++;
          var over = dueMap[need.id];
          var b = button('', 'job open kind-' + need.kind + (over > 0 ? ' overdue' : ''), null, 'open-faces');
          b.setAttribute('data-need', need.id);
          b.appendChild(el('span', 'job-icon', kind.icon));
          var main2 = el('div', 'job-main');
          main2.appendChild(el('div', 'job-label', need.label));
          if (over > 0) {
            main2.appendChild(el('div', 'job-over', whenWord(-over)));
          }
          b.appendChild(main2);
          card.appendChild(b);
        }
      });
      if (!shown) {
        card.appendChild(el('p', 'muted',
          needs.length ? 'Nothing due today.' : 'No jobs yet — add some in Setup.'));
      } else if (!open) {
        card.appendChild(el('p', 'all-done', 'All done for today!'));
      }
      content.appendChild(card);
    });
  }

  /* What the Undo button will remove, so nobody taps it blind. */
  function undoLabel(c, state) {
    if (!c) return 'Undo last job';
    var need = findById(state.needs, c.needId);
    var member = findById(state.members, c.memberId);
    var pet = need ? findById(state.pets, need.petId) : null;
    var what = need ? need.label : 'last job';
    if (pet) what += ' for ' + pet.name;
    if (member) what += ' (' + member.name + ')';
    return 'Undo: ' + what;
  }

  function describeUndo(c) {
    var state = PC.store.get();
    var need = findById(state.needs, c.needId);
    var member = findById(state.members, c.memberId);
    var pet = need ? findById(state.pets, need.petId) : null;
    var what = need ? need.label : 'the last job';
    if (pet) what += ' for ' + pet.name;
    if (member) what += ' (' + member.name + ')';
    return 'Undid: ' + what;
  }

  /* ---- faces overlay ---- */

  function renderOverlay() {
    if (!facesFor) {
      overlay.hidden = true;
      overlay.innerHTML = '';
      return;
    }
    var state = PC.store.get();
    var need = findById(state.needs, facesFor);
    if (!need) {
      facesFor = null;
      overlay.hidden = true;
      overlay.innerHTML = '';
      return;
    }
    var pet = findById(state.pets, need.petId);
    overlay.hidden = false;
    overlay.innerHTML = '';
    var panel = el('div', 'faces-panel');
    var title = 'Who did ' + need.label;
    if (pet) title += ' for ' + pet.name;
    panel.appendChild(el('h2', '', title + '?'));
    if (!state.members.length) {
      panel.appendChild(el('p', 'muted', 'Add family members in Setup first.'));
    }
    var grid = el('div', 'faces-grid');
    state.members.forEach(function (m) {
      var b = button('', 'face-btn', null, 'do-job');
      b.setAttribute('data-need', need.id);
      b.setAttribute('data-member', m.id);
      b.appendChild(el('span', 'face-emoji', m.face));
      b.appendChild(el('span', 'face-name', m.name));
      grid.appendChild(b);
    });
    panel.appendChild(grid);
    panel.appendChild(button('Cancel', 'btn cancel-btn', null, 'close-faces'));
    overlay.appendChild(panel);
  }

  /* ---- Coming up ---- */

  function renderComing() {
    var state = PC.store.get();
    /* 90 days so jobs coming back after weeks or months (a vet visit
       in March, monthly worm tablets) show up in time; the plan
       function keeps its 30-day default for other callers */
    var items = PC.plan.comingUp(state, todayStr(), 90);
    content.appendChild(el('h2', 'section-title', 'Next 90 days'));
    if (!items.length) {
      content.appendChild(el('p', 'muted', 'Nothing coming up.'));
      return;
    }
    var list = el('div', 'coming-list');
    items.forEach(function (it) {
      var kind = kindOf(it.need.kind);
      var row = el('div', 'coming-row kind-' + it.need.kind + (it.daysUntil < 0 ? ' overdue' : ''));
      row.appendChild(el('span', 'job-icon', kind.icon));
      var main = el('div', 'job-main');
      main.appendChild(el('div', 'job-label',
        it.need.label + (it.pet ? ' \u00b7 ' + it.pet.name : '')));
      main.appendChild(el('div', 'job-when', whenWord(it.daysUntil)));
      row.appendChild(main);
      list.appendChild(row);
    });
    content.appendChild(list);
  }

  /* ---- Pets and Week: rendered by PC.pets / PC.week ---- */

  function renderPets() {
    var state = PC.store.get();
    if (petPage) {
      var pet = findById(state.pets, petPage);
      if (!pet) { petPage = null; renderPets(); return; }
      content.appendChild(button('\u2190 All pets', 'btn back-btn', null, 'close-pet'));
      var box = el('div', 'pet-page');
      box.id = 'pet-page';
      content.appendChild(box);
      PC.pets.render(box, petPage);
      return;
    }
    if (!state.pets.length) {
      content.appendChild(el('p', 'muted', 'No pets yet. Add them in Setup.'));
      return;
    }
    var list = el('div', 'pet-list');
    state.pets.forEach(function (p) {
      var b = button('', 'pet-list-btn', null, 'open-pet');
      b.setAttribute('data-pet', p.id);
      b.appendChild(el('span', 'pet-emoji', p.emoji));
      b.appendChild(el('span', 'pet-name', p.name));
      list.appendChild(b);
    });
    content.appendChild(list);
  }

  function renderWeek() {
    var box = el('div', 'week-page');
    box.id = 'week-page';
    content.appendChild(box);
    PC.week.render(box);
  }

  /* ---- Setup ---- */

  function picker(label, options, picked, action, dataKey) {
    var wrap = el('div', 'picker');
    wrap.appendChild(el('span', 'picker-label', label));
    var grid = el('div', 'picker-grid');
    options.forEach(function (o) {
      var b = button(o, 'pick-btn' + (picked === o ? ' picked' : ''), null, action);
      b.setAttribute(dataKey, o);
      grid.appendChild(b);
    });
    wrap.appendChild(grid);
    return wrap;
  }

  function renderSetup() {
    var state = PC.store.get();

    content.appendChild(el('h2', 'section-title', 'Family'));
    var mbox = el('div', 'need-group');
    if (!state.members.length) mbox.appendChild(el('p', 'muted', 'No family members yet.'));
    state.members.forEach(function (m) {
      mbox.appendChild(namedRow(m.face, m.name, 'member', m.id));
    });
    content.appendChild(mbox);

    var mrow = el('div', 'form-row');
    var mInput = el('input', 'text-input');
    mInput.id = 'member-name';
    mInput.type = 'text';
    mInput.placeholder = 'Name';
    mInput.setAttribute('data-field', 'memberName');
    mInput.value = form.memberName;
    mrow.appendChild(mInput);
    mrow.appendChild(button('Add', 'btn add-btn', 'add-member', 'add-member'));
    content.appendChild(mrow);
    content.appendChild(picker('Face:', FACES, form.memberFace, 'pick-face', 'data-face'));

    content.appendChild(el('h2', 'section-title', 'Pets'));
    var pbox = el('div', 'need-group');
    if (!state.pets.length) pbox.appendChild(el('p', 'muted', 'No pets yet.'));
    state.pets.forEach(function (p) {
      pbox.appendChild(namedRow(p.emoji, p.name, 'pet', p.id));
    });
    content.appendChild(pbox);

    var prow = el('div', 'form-row');
    var pInput = el('input', 'text-input');
    pInput.id = 'pet-name';
    pInput.type = 'text';
    pInput.placeholder = 'Name';
    pInput.setAttribute('data-field', 'petName');
    pInput.value = form.petName;
    prow.appendChild(pInput);
    prow.appendChild(button('Add', 'btn add-btn', 'add-pet', 'add-pet'));
    content.appendChild(prow);
    content.appendChild(picker('Animal:', PET_EMOJIS, form.petEmoji, 'pick-emoji', 'data-emoji'));

    content.appendChild(el('h2', 'section-title', 'Jobs'));
    if (!state.pets.length) {
      content.appendChild(el('p', 'muted', 'Add a pet first, then its jobs.'));
    }
    state.pets.forEach(function (pet) {
      var box = el('div', 'need-group');
      box.appendChild(el('h3', 'need-pet-head', pet.emoji + ' ' + pet.name));
      var needs = PC.store.needs(pet.id);
      if (!needs.length) box.appendChild(el('p', 'muted', 'No jobs yet.'));
      needs.forEach(function (need) {
        var kind = kindOf(need.kind);
        var row = el('div', 'need-row');
        var icon = el('span', 'job-icon', kind.icon);
        /* the row is taller now (next-due editor); keep the icon and the
           delete button up at the job title line instead of centering */
        icon.style.alignSelf = 'flex-start';
        icon.style.marginTop = '2px';
        row.appendChild(icon);
        var main = el('div', 'job-main');
        main.appendChild(el('div', 'job-label', need.label));
        main.appendChild(el('div', 'job-when', everyWord(need.everyDays)));
        var ndInput = el('input', 'text-input');
        ndInput.type = 'date';
        ndInput.value = need.nextDue || todayStr();
        ndInput.setAttribute('data-next-due', need.id);
        main.appendChild(labeled('Next due', ndInput));
        row.appendChild(main);
        var del = deleteButton('need', need.id);
        del.style.alignSelf = 'flex-start';
        row.appendChild(del);
        box.appendChild(row);
      });
      content.appendChild(box);
    });

    if (state.pets.length) {
      var ids = state.pets.map(function (p) { return p.id; });
      if (ids.indexOf(form.needPet) === -1) form.needPet = ids[0];
      var f = el('div', 'need-form');
      f.appendChild(el('h3', 'need-pet-head', 'Add a job'));

      var petSel = el('select', 'select-input');
      petSel.id = 'need-pet';
      petSel.setAttribute('data-field', 'needPet');
      state.pets.forEach(function (p) {
        var o = el('option', '', p.emoji + ' ' + p.name);
        o.value = p.id;
        if (p.id === form.needPet) o.selected = true;
        petSel.appendChild(o);
      });
      f.appendChild(labeled('Pet', petSel));

      var kindSel = el('select', 'select-input');
      kindSel.id = 'need-kind';
      kindSel.setAttribute('data-field', 'needKind');
      KINDS.forEach(function (k) {
        var o = el('option', '', k.icon + ' ' + k.name);
        o.value = k.id;
        if (k.id === form.needKind) o.selected = true;
        kindSel.appendChild(o);
      });
      f.appendChild(labeled('Kind', kindSel));

      var lab = el('input', 'text-input');
      lab.id = 'need-label';
      lab.type = 'text';
      lab.placeholder = 'What, like Food or Walk';
      lab.setAttribute('data-field', 'needLabel');
      lab.value = form.needLabel;
      f.appendChild(labeled('Job', lab));

      var freqSel = el('select', 'select-input');
      freqSel.id = 'need-freq';
      freqSel.setAttribute('data-field', 'needFreq');
      FREQUENCIES.forEach(function (fr) {
        var o = el('option', '', fr.name);
        o.value = fr.v;
        if (fr.v === String(form.needFreq)) o.selected = true;
        freqSel.appendChild(o);
      });
      f.appendChild(labeled('How often', freqSel));

      if (String(form.needFreq) === 'custom') {
        var cust = el('input', 'text-input');
        cust.id = 'need-custom';
        cust.type = 'number';
        cust.min = '1';
        cust.placeholder = 'Days';
        cust.setAttribute('data-field', 'needCustom');
        cust.value = form.needCustom;
        f.appendChild(labeled('Every how many days', cust));
      }

      var ndInput = el('input', 'text-input');
      ndInput.type = 'date';
      ndInput.id = 'need-next-due';
      ndInput.setAttribute('data-field', 'needNextDue');
      ndInput.value = form.needNextDue || todayStr();
      f.appendChild(labeled('Next due', ndInput));

      if (formError) f.appendChild(el('p', 'form-error', formError));
      f.appendChild(button('Add job', 'btn add-btn', 'add-need', 'add-need'));
      content.appendChild(f);
    } else if (formError) {
      content.appendChild(el('p', 'form-error', formError));
    }
  }

  /* ---- root render ---- */

  function render() {
    renderTabs();
    content.innerHTML = '';
    if (ui.tab === 'today') renderToday();
    else if (ui.tab === 'coming') renderComing();
    else if (ui.tab === 'pets') renderPets();
    else if (ui.tab === 'week') renderWeek();
    else renderSetup();
    renderOverlay();
  }

  /* ---- events ---- */

  document.addEventListener('click', function (ev) {
    if (ev.target === overlay) {
      facesFor = null;
      render();
      return;
    }
    var t = ev.target.closest ? ev.target.closest('[data-action]') : null;
    if (!t) return;
    var action = t.getAttribute('data-action');
    if (action !== 'delete') confirmDelete = null;

    if (action === 'tab') {
      ui.tab = t.getAttribute('data-tab');
      facesFor = null;
      saveUI();
      render();
    } else if (action === 'open-faces') {
      facesFor = t.getAttribute('data-need');
      undoMsg = null;
      render();
    } else if (action === 'close-faces') {
      facesFor = null;
      render();
    } else if (action === 'do-job') {
      PC.store.complete(t.getAttribute('data-need'), t.getAttribute('data-member'),
        new Date().toISOString());
      facesFor = null;
      undoMsg = null;
      render();
    } else if (action === 'undo') {
      var removed = PC.store.undoLast();
      undoMsg = removed ? describeUndo(removed) : 'Nothing to undo.';
      render();
    } else if (action === 'pick-face') {
      form.memberFace = t.getAttribute('data-face');
      render();
    } else if (action === 'add-member') {
      var name = (form.memberName || '').trim();
      if (!name) {
        formError = 'Type a name first.';
      } else {
        PC.store.addMember(name, form.memberFace);
        form.memberName = '';
        formError = null;
      }
      render();
    } else if (action === 'pick-emoji') {
      form.petEmoji = t.getAttribute('data-emoji');
      render();
    } else if (action === 'add-pet') {
      var pname = (form.petName || '').trim();
      if (!pname) {
        formError = 'Type a name first.';
      } else {
        PC.store.addPet(pname, form.petEmoji);
        form.petName = '';
        formError = null;
      }
      render();
    } else if (action === 'delete') {
      var dtype = t.getAttribute('data-kind');
      var did = t.getAttribute('data-id');
      if (confirmDelete && confirmDelete.type === dtype && confirmDelete.id === did) {
        if (dtype === 'member') PC.store.removeMember(did);
        else if (dtype === 'pet') PC.store.removePet(did);
        else PC.store.removeNeed(did);
        confirmDelete = null;
        if (petPage === did) petPage = null;
        if (facesFor === did) facesFor = null;
      } else {
        confirmDelete = { type: dtype, id: did };
      }
      render();
    } else if (action === 'add-need') {
      var label = (form.needLabel || '').trim();
      var days = String(form.needFreq) === 'custom'
        ? parseInt(form.needCustom, 10)
        : parseInt(form.needFreq, 10);
      if (!form.needPet) {
        formError = 'Add a pet first.';
      } else if (!label) {
        formError = 'Type what the pet needs, like Food or Walk.';
      } else if (!days || days < 1) {
        formError = 'Choose how often, in days.';
      } else {
        PC.store.addNeed(form.needPet, form.needKind, label, days, form.needNextDue || undefined);
        form.needLabel = '';
        form.needCustom = '';
        form.needNextDue = '';
        formError = null;
      }
      render();
    } else if (action === 'open-pet') {
      petPage = t.getAttribute('data-pet');
      render();
    } else if (action === 'close-pet') {
      petPage = null;
      render();
    }
  });

  document.addEventListener('input', function (ev) {
    var f = ev.target.getAttribute && ev.target.getAttribute('data-field');
    if (f) {
      form[f] = ev.target.value;
      formError = null;
    }
  });

  document.addEventListener('change', function (ev) {
    var t = ev.target;
    var nd = t.getAttribute && t.getAttribute('data-next-due');
    if (nd) {
      /* a Setup job row's next-due date was edited; an empty or invalid
       * date is refused by the store and the row keeps the old value */
      PC.store.setNextDue(nd, t.value);
      render();
      return;
    }
    var f = t.getAttribute && t.getAttribute('data-field');
    if (f) form[f] = t.value;
    if (f && t.tagName === 'SELECT') render();
  });

  /* ---- start ---- */

  PC.store.load();
  var tabIds = TABS.map(function (t) { return t.id; });
  if (tabIds.indexOf(ui.tab) === -1) {
    ui.tab = PC.store.pets().length ? 'today' : 'setup';
  }
  render();
})();
