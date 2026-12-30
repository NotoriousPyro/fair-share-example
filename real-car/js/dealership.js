/* Real Car — dealership: a four-car lot on the country fringe (east of the
 * x=100 road at z=-200). Stock registers before world.init so the existing
 * parked-car batcher draws it; forsale entries cannot be entered until
 * bought. Ownership, model and last parked pose persist in RC.save. The
 * normal parked-car path then drives and re-enters the car without theft.
 *
 * A radio choice names every available model and price. The existing E key
 * and HUD Buy button purchase the selected car; one hint line gives the
 * price, platform-correct next action and any failed-buy reason. Owned
 * poses save on exit and before reload. A car left in START's clear radius
 * returns to its display spot on reload so it cannot overlap the new round.
 */
window.RC = window.RC || {};
RC.dealership = (function () {
  'use strict';

  var PRICE_SEDAN = 150;   /* wallet starts at 200 (RC.save defaults) */
  var PRICE_VAN = 180;
  var BUY_RADIUS = 4.5;    /* m from the display car's center */
  var STOP_KMH = 5;        /* shop rule: stop inside the marker to buy */
  var TOAST_MS = 3500;

  /* forecourt slab between the sales office (placements.js) and the road */
  var LOT = { x: 125, z: -200, w: 38, d: 44 };

  /* Display stock faces west. ids are stable save keys; board is the
     price-board spot just off the car's nose on the road side. */
  var STOCK = [
    { id: 'sedan-red', model: 'vehicles.sedan', name: 'Sedan', variant: 0x8c3a3a,
      price: PRICE_SEDAN, x: 122, z: -194, rotationY: Math.PI / 2, board: [119.0, -192.0] },
    { id: 'van', model: 'vehicles.van', name: 'Van', price: PRICE_VAN,
      x: 122, z: -206, rotationY: Math.PI / 2, board: [119.0, -208.0] },
    { id: 'sedan-blue', model: 'vehicles.sedan', name: 'Blue sedan', variant: 0x4f86c6,
      price: 165, x: 122, z: -182, rotationY: Math.PI / 2, board: [119.0, -180.0] },
    { id: 'sedan-green', model: 'vehicles.sedan', name: 'Green sedan', variant: 0x3f6b4f,
      price: 170, x: 122, z: -218, rotationY: Math.PI / 2, board: [119.0, -216.0] }
  ];

  var initialized = false;
  var built = false;
  var selected = -1;
  var currentOwned = null;
  var hintEl = null;    /* one element for the persistent hint and toasts */
  var choiceEl = null;
  var toastText = '';
  var toastUntil = 0;
  var prevInteract = false;
  var interactCode = 'KeyE';

  function findStock(id) {
    for (var i = 0; i < STOCK.length; i++) {
      if (STOCK[i].id === String(id)) return STOCK[i];
    }
    return null;
  }

  function findEntry(id) {
    var list = (RC.data && RC.data.parkedCars) || [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e && e.edgeId === 'dealership' && String(e.t) === String(id)) return e;
    }
    return null;
  }

  function isOwnedEntry(e) {
    return !!(e && e.edgeId === 'dealership' && e.owned);
  }

  function validRecord(r) {
    return !!(r && typeof r.id === 'string' && r.id &&
      (r.model === 'vehicles.sedan' || r.model === 'vehicles.van') &&
      typeof r.x === 'number' && isFinite(r.x) &&
      typeof r.z === 'number' && isFinite(r.z) &&
      typeof r.rotationY === 'number' && isFinite(r.rotationY));
  }

  function recordFor(e) {
    var s = findStock(e.t);
    var r = { id: String(e.t), model: e.model,
      name: s ? s.name : (e.name || 'Car'), price: s ? s.price : (e.price || 0),
      x: e.x, z: e.z, rotationY: e.rotationY || 0 };
    if (typeof e.variant === 'number') r.variant = e.variant;
    return r;
  }

  function persistOwned(e, pose) {
    if (!isOwnedEntry(e) || !RC.save || typeof RC.save.saveOwnedCar !== 'function') return;
    if (pose && pose.pos && typeof pose.pos.x === 'number' && typeof pose.pos.z === 'number') {
      e.x = pose.pos.x; e.z = pose.pos.z;
      e.rotationY = pose.heading || 0;
    }
    RC.save.saveOwnedCar(recordFor(e));
  }

  function saveCurrentOwned() {
    var ps = RC.player && RC.player.state;
    var e = currentOwned;
    if (ps && ps.mode === 'driving' && ps.car && isOwnedEntry(ps.car.entry)) {
      e = ps.car.entry;
    }
    if (e) persistOwned(e, RC.car && RC.car.state);
  }

  function init() {
    if (initialized) return;
    initialized = true;
    if (!RC.data) RC.data = {};
    if (!RC.data.parkedCars) RC.data.parkedCars = [];
    for (var i = 0; i < STOCK.length; i++) {
      var s = STOCK[i];
      var e = findEntry(s.id);
      if (!e) {
        e = { edgeId: 'dealership', t: s.id };
        RC.data.parkedCars.push(e);
      }
      s.entry = e;
      e.x = s.x; e.z = s.z; e.rotationY = s.rotationY;
      e.model = s.model; e.name = s.name; e.price = s.price;
      e.forsale = true; e.owned = false;
      if (s.variant !== undefined) e.variant = s.variant;
      else delete e.variant;
    }
    var records = RC.save && RC.save.load() ? (RC.save.load().ownedCars || []) : [];
    for (var r = 0; r < records.length; r++) {
      var rec = records[r];
      if (!validRecord(rec)) continue;
      var stock = findStock(rec.id);
      var owned = stock ? stock.entry : findEntry(rec.id);
      if (!owned) {
        owned = { edgeId: 'dealership', t: rec.id };
        RC.data.parkedCars.push(owned);
        if (stock) stock.entry = owned;
      }
      var x = rec.x, z = rec.z, heading = rec.rotationY;
      var start = RC.data.pois && RC.data.pois.start;
      var relocated = false;
      if (stock && start) {
        var dx = x - start.x, dz = z - start.z;
        if (dx * dx + dz * dz < 144) {
          x = stock.x; z = stock.z; heading = stock.rotationY;
          relocated = true;
        }
      }
      owned.x = x; owned.z = z; owned.rotationY = heading;
      owned.model = rec.model; owned.owned = true; owned.forsale = false;
      owned.name = rec.name || (stock ? stock.name : 'Car');
      owned.price = typeof rec.price === 'number' ? rec.price : (stock ? stock.price : 0);
      if (typeof rec.variant === 'number') owned.variant = rec.variant;
      else if (stock && stock.variant !== undefined) owned.variant = stock.variant;
      else delete owned.variant;
      if (relocated) persistOwned(owned, null);
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('beforeunload', saveCurrentOwned);
    }
  }

  /* A bought car left on the start goes back to its lot spot before the
     round reset puts the meshes at their entries (player.js init). */
  function clearStart() {
    var start = RC.data && RC.data.pois && RC.data.pois.start;
    if (!start) return;
    currentOwned = null;
    var kept = {};
    ((RC.save && RC.save.load().ownedCars) || []).forEach(function (r) { kept[r.id] = true; });
    for (var i = 0; i < STOCK.length; i++) {
      var s = STOCK[i], e = s.entry;
      if (!isOwnedEntry(e)) continue;
      if (!kept[s.id]) {
        /* New game emptied the save: the car goes back on sale. */
        var mesh = null;
        RC.core.scene.traverse(function (o) {
          if (!mesh && o.userData.size && Math.abs(o.position.x - e.x) < 0.75 &&
              Math.abs(o.position.z - e.z) < 0.75 && o.children.length) mesh = o;
        });
        if (mesh) {
          mesh.position.set(s.x, 0, s.z);
          mesh.rotation.set(0, s.rotationY, 0);
        }
        e.x = s.x; e.z = s.z; e.rotationY = s.rotationY;
        e.owned = false; e.forsale = true;
        continue;
      }
      var dx = e.x - start.x, dz = e.z - start.z;
      if (dx * dx + dz * dz >= 144) continue;
      e.x = s.x; e.z = s.z; e.rotationY = s.rotationY;
      persistOwned(e, null);
    }
  }

  function trackOwned() {
    var ps = RC.player && RC.player.state;
    if (ps && ps.mode === 'driving' && ps.car && isOwnedEntry(ps.car.entry)) {
      currentOwned = ps.car.entry;
      return;
    }
    if (currentOwned) {
      if (ps && ps.mode === 'foot') persistOwned(currentOwned, RC.car && RC.car.state);
      currentOwned = null;
    }
  }

  /* Canvas-lettered sign face, the street.js makeCanvas/texFrom pattern:
     cream board, dark border, bold centered text; null without document. */
  function signTexture(text, w, h, fontPx) {
    if (typeof document === 'undefined') return null;
    var cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    var g = cv.getContext('2d');
    if (!g) return null;
    g.fillStyle = '#f0f0e8';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2e3238';
    g.lineWidth = 8;
    g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#2e3238';
    g.font = 'bold ' + fontPx + 'px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 4, w - 40);
    var t = new THREE.CanvasTexture(cv);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  /* CAR SALES sign at the lot's road edge: two posts and a wide board,
     built facing local -Z like street.js signPost; the group is turned
     so the face looks west at the road. */
  function buildSign() {
    var g = new THREE.Group();
    g.name = 'dealership-sign';
    var wood = new THREE.MeshLambertMaterial({ color: 0x5a4a3a });
    var postGeo = new THREE.BoxGeometry(0.14, 2.6, 0.14);
    [-1.5, 1.5].forEach(function (x) {
      var p = new THREE.Mesh(postGeo, wood);
      p.position.set(x, 1.3, 0.06);   /* posts behind the board */
      g.add(p);
    });
    var board = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.1, 0.08),
      new THREE.MeshLambertMaterial({ color: 0xf0f0e8 }));
    board.position.set(0, 2.15, 0);
    g.add(board);
    var tex = signTexture('CAR SALES', 512, 160, 76);
    var face = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.95),
      tex ? new THREE.MeshLambertMaterial({ map: tex })
          : new THREE.MeshLambertMaterial({ color: 0xf0f0e8 }));
    face.position.set(0, 2.15, -0.05);
    face.rotation.y = Math.PI;       /* readable from local -Z */
    g.add(face);
    g.position.set(107.5, 0, -188.5);
    g.rotation.y = Math.PI / 2;      /* local -Z -> world -X, the road */
    return g;
  }

  function meshAt(world, e) {
    if (!world || !e) return null;
    var kids = world.children;
    for (var i = 0; i < kids.length; i++) {
      var o = kids[i];
      if (Math.abs(o.position.x - e.x) < 0.75 &&
          Math.abs(o.position.z - e.z) < 0.75 && o.children.length) return o;
    }
    return null;
  }

  function build() {
    var scene = RC.core && RC.core.scene;
    var world = scene && typeof scene.getObjectByName === 'function' ?
      scene.getObjectByName('world') : null;
    if (!world || typeof THREE === 'undefined') return false;
    /* forecourt slab so the lot reads as a lot, not open grass */
    var slab = new THREE.Mesh(
      new THREE.PlaneGeometry(LOT.w, LOT.d),
      new THREE.MeshLambertMaterial({ color: 0x3a3a3c }));
    slab.rotation.x = -Math.PI / 2;
    slab.position.set(LOT.x, 0.02, LOT.z);   /* road surface height */
    slab.name = 'dealership-forecourt';
    world.add(slab);
    /* world.init built and batched these roots from the registered
       entries. Link them for price boards and draw measurements. */
    for (var i = 0; i < STOCK.length; i++) {
      var s = STOCK[i];
      s.mesh = meshAt(world, s.entry);
    }
    /* price boards at the cars (street.js signPost, face turned west)
       and the CAR SALES sign at the road edge */
    if (RC.models && RC.models.street &&
        typeof RC.models.street.signPost === 'function') {
      for (var b = 0; b < STOCK.length; b++) {
        if (!STOCK[b].entry.forsale) continue;
        var board = RC.models.street.signPost('$' + STOCK[b].price);
        board.position.set(STOCK[b].board[0], 0, STOCK[b].board[1]);
        board.rotation.y = Math.PI / 2;
        board.name = 'dealership-price-' + b;
        world.add(board);
        STOCK[b].boardMesh = board;
      }
    }
    world.add(buildSign());
    built = true;
    return true;
  }

  function playerPos() {
    var p = RC.player && RC.player.state;
    if (p && p.mode === 'foot' && p.pos) return { pos: p.pos, onFoot: true };
    var c = RC.car && RC.car.state;
    if (c && c.pos) {
      return { pos: c.pos, onFoot: false, speed: Math.abs(c.speed || 0) };
    }
    return null;
  }

  function wantedStars() {
    return RC.police && RC.police.state ? (RC.police.state.wanted || 0) : 0;
  }

  /* Nearest available car opens the lot UI and supplies the initial
     selection. A radio choice then stays selected while the lot is open. */
  function nearestStock(pp) {
    var best = -1, bestD = BUY_RADIUS * BUY_RADIUS;
    for (var i = 0; i < STOCK.length; i++) {
      var s = STOCK[i];
      if (!s.entry || !s.entry.forsale || !s.mesh) continue;
      var dx = s.x - pp.pos.x, dz = s.z - pp.pos.z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function selectedStock(pp) {
    var nearest = nearestStock(pp);
    if (nearest === -1) { selected = -1; return -1; }
    if (selected < 0 || !STOCK[selected] || !STOCK[selected].entry.forsale) {
      selected = nearest;
    }
    return selected;
  }

  function isPhoneLike() {
    if (typeof window === 'undefined') return false;
    if (window.innerWidth < 761) return true;
    return (navigator.maxTouchPoints || 0) > 0;
  }

  /* Public hint for the HUD's phone Buy button and the hint line: null
     when the lot is out of reach, else the selected car, its price and
     why a buy would fail right now (reason null = can buy). */
  function hint() {
    if (!built) return null;
    var pp = playerPos();
    if (!pp) return null;
    var i = selectedStock(pp);
    if (i === -1) return null;
    var s = STOCK[i];
    var reason = null;
    if (wantedStars() > 0) reason = 'no buying with wanted stars';
    else if (!pp.onFoot && pp.speed * 3.6 >= STOP_KMH) reason = 'stop the car to buy';
    else if (RC.save && typeof RC.save.wallet === 'function' &&
             RC.save.wallet() < s.price) {
      reason = 'wallet $' + RC.save.wallet() + ', need $' + s.price;
    }
    return { index: i, name: s.name, price: s.price, reason: reason,
      phone: isPhoneLike() };
  }

  function hintText(h) {
    if (h.reason) return h.name + ' $' + h.price + ' - ' + h.reason;
    return h.name + ' $' + h.price + ' - ' +
      (h.phone ? 'tap Buy' : 'press E to buy');
  }

  function ensureHintEl() {
    if (typeof document === 'undefined' || !document.body) return;
    if (hintEl && hintEl.parentNode) return;
    hintEl = document.createElement('div');
    hintEl.className = 'shop-msg dealership-msg';
    document.body.appendChild(hintEl);
  }

  function ensureChoiceEl() {
    if (typeof document === 'undefined' || !document.body) return;
    if (choiceEl && choiceEl.parentNode) return;
    choiceEl = document.createElement('div');
    choiceEl.id = 'dealership-choice';
    choiceEl.className = 'dealership-choice';
    var title = document.createElement('div');
    title.className = 'dealership-choice-title';
    title.textContent = 'Choose a car';
    choiceEl.appendChild(title);
    for (var i = 0; i < STOCK.length; i++) {
      (function (index) {
        var s = STOCK[index];
        var label = document.createElement('label');
        label.className = 'dealership-choice-row';
        var input = document.createElement('input');
        input.type = 'radio'; input.name = 'dealership-model';
        input.id = 'dealership-model-' + s.id; input.value = index;
        input.addEventListener('change', function () {
          if (input.checked) selected = index;
        });
        var text = document.createElement('span');
        text.textContent = s.name + ' — $' + s.price;
        label.appendChild(input); label.appendChild(text);
        choiceEl.appendChild(label);
        s.choiceInput = input; s.choiceLabel = label;
      })(i);
    }
    document.body.appendChild(choiceEl);
  }

  function renderChoice(h) {
    if (h) ensureChoiceEl();
    if (typeof document !== 'undefined' && document.body) {
      if (h) document.body.classList.add('dealership-open');
      else document.body.classList.remove('dealership-open');
    }
    for (var i = 0; i < STOCK.length; i++) {
      var s = STOCK[i];
      var available = !!(s.entry && s.entry.forsale);
      if (s.boardMesh) s.boardMesh.visible = available;
      if (s.choiceLabel) s.choiceLabel.style.display = available ? '' : 'none';
      if (s.choiceInput) {
        s.choiceInput.disabled = !available;
        s.choiceInput.checked = available && i === selected;
      }
    }
    if (choiceEl) choiceEl.style.display = h ? '' : 'none';
  }

  /* attempt result: shows over the hint line for TOAST_MS, then the
     hint line returns (update() re-renders every frame) */
  function toast(msg) {
    toastText = msg;
    toastUntil = Date.now() + TOAST_MS;
  }

  function tryBuy() {
    var pp = playerPos();
    if (!pp) return false;
    var i = selectedStock(pp);
    if (i === -1) return false;      /* E elsewhere: stay silent */
    var s = STOCK[i];
    if (wantedStars() > 0) {
      toast('No buying with wanted stars');
      return false;
    }
    if (!pp.onFoot && pp.speed * 3.6 >= STOP_KMH) {
      toast('Stop the car to buy');
      return false;
    }
    if (!RC.save || typeof RC.save.spendWallet !== 'function') return false;
    if (typeof RC.save.wallet === 'function' && RC.save.wallet() < s.price) {
      toast('Need $' + s.price + ' — wallet $' + RC.save.wallet());
      return false;
    }
    if (!RC.save.spendWallet(s.price)) return false;
    var entry = s.entry;
    entry.forsale = false; entry.owned = true;
    persistOwned(entry, null);
    selected = -1;
    toast('Bought ' + s.name + ' $' + s.price + ' — ' +
      (isPhoneLike() ? 'tap Enter' : 'press F') + ' near the car');
    if (RC.audio && typeof RC.audio.click === 'function') {
      try { RC.audio.click(); } catch (e) { /* a broken sound never blocks */ }
    }
    return true;
  }

  function update() {
    if (!built && !build()) return;
    trackOwned();
    var keys = (RC.data && RC.data.inputMap && RC.data.inputMap.keys) || {};
    interactCode = (keys.interact && keys.interact[0]) || 'KeyE';
    var input = RC.core && RC.core.input;
    var down = !!(input && input.keys && input.keys[interactCode]);
    if (down && !prevInteract) tryBuy();
    prevInteract = down;
    /* hint line / toast result, re-rendered every frame */
    var h = hint();
    renderChoice(h);
    var now = Date.now();
    var show = now < toastUntil ? toastText : (h ? hintText(h) : null);
    if (show === null) {
      if (hintEl) hintEl.style.display = 'none';
    } else {
      ensureHintEl();
      if (hintEl) {
        if (hintEl.textContent !== show) hintEl.textContent = show;
        hintEl.style.display = '';
      }
    }
  }

  return {
    init: init,
    clearStart: clearStart,
    update: update,
    hint: hint,
    stock: STOCK
  };
})()