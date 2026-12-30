/* Real Car — dealership: a two-car lot on the country fringe (east of the
 * x=100 road at z=-200, mid-edge between N2 and N6) where wallet cash buys
 * a display car. Unsold stock is scenery: nearestCar only sees data
 * entries, props, his own car and traffic, so a display car cannot be
 * entered until it is bought. A bought car joins RC.data.parkedCars
 * flagged owned, and because its mesh already sits as a world-group child
 * at the entry spot, the normal parked-car path takes over — F enters,
 * player.js drives it, exit leaves it as a re-enterable prop, round reset
 * returns it to its spot. player.js skips the theft report for owned
 * entries, so buying is legal. Buy interaction follows the corner-shop
 * pattern (weapons.js tryShopRestock): E edge, on foot or stopped under
 * 5 km/h, no wanted stars, RC.save.spendWallet.
 *
 * Review pass: the lot carries a CAR SALES sign at the road edge and a
 * price board at each car; while an unsold car is in reach a persistent
 * line names it, its price and the key (phone: tap Buy), or says why a
 * buy fails right now (stars, still rolling, short wallet); the HUD's
 * phone Buy button shows here too, labeled with the price, and drives the
 * same interact key. app.js calls this update BEFORE RC.car.update, so
 * the display cars are in the world group when car.js collects its static
 * obstacles on that first update — they are solid, and a bought car driven
 * away stops being solid at its old spot like any taken parked car.
 * Fixed stock and prices inline; no persistence across reloads (the
 * wallet persists; stock resets). */
window.RC = window.RC || {};
RC.dealership = (function () {
  'use strict';

  var PRICE_SEDAN = 150;   /* wallet starts at 200 (RC.save defaults) */
  var PRICE_VAN = 180;
  var BUY_RADIUS = 4.5;    /* m from the display car's center */
  var STOP_KMH = 5;        /* shop rule: stop inside the marker to buy */
  var TOAST_MS = 3500;

  /* forecourt slab between the sales office (placements.js) and the road */
  var LOT = { x: 125, z: -200, w: 38, d: 28 };

  /* display stock, facing the road (west): vehicles face -Z at
     rotationY 0, so facing -X is rotationY +PI/2. board is the price
     board spot, just off the car's nose on the road side. */
  var STOCK = [
    { model: 'vehicles.sedan', name: 'Sedan', variant: 0x8c3a3a, price: PRICE_SEDAN,
      x: 122, z: -194, rotationY: Math.PI / 2, board: [119.0, -192.0] },
    { model: 'vehicles.van', name: 'Van', price: PRICE_VAN,
      x: 122, z: -206, rotationY: Math.PI / 2, board: [119.0, -208.0] }
  ];

  var built = false;
  var sold = [];        /* stock indices already bought */
  var hintEl = null;    /* one element for the persistent hint and toasts */
  var toastText = '';
  var toastUntil = 0;
  var prevInteract = false;
  var interactCode = 'KeyE';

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
    /* display cars as world-group children at their stock spots, so
       player.js parkedMesh() finds one once its data entry exists, and
       car.js buildObstacles collects them (app.js updates this module
       before RC.car.update) */
    for (var i = 0; i < STOCK.length; i++) {
      var s = STOCK[i];
      var parts = String(s.model).split('.');
      var coll = RC.models && RC.models[parts[0]];
      var fn = coll && coll[parts[1]];
      if (typeof fn !== 'function') continue;
      var obj = s.variant !== undefined ? fn(s.variant) : fn();
      if (!obj) continue;
      obj.position.set(s.x, 0, s.z);
      obj.rotation.y = s.rotationY;
      obj.name = 'dealership-stock-' + i;
      world.add(obj);
      s.mesh = obj;
    }
    /* price boards at the cars (street.js signPost, face turned west)
       and the CAR SALES sign at the road edge */
    if (RC.models && RC.models.street &&
        typeof RC.models.street.signPost === 'function') {
      for (var b = 0; b < STOCK.length; b++) {
        var board = RC.models.street.signPost('$' + STOCK[b].price);
        board.position.set(STOCK[b].board[0], 0, STOCK[b].board[1]);
        board.rotation.y = Math.PI / 2;
        board.name = 'dealership-price-' + b;
        world.add(board);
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

  /* nearest unsold display car in reach — the same pick tryBuy makes */
  function nearestStock(pp) {
    var best = -1, bestD = BUY_RADIUS * BUY_RADIUS;
    for (var i = 0; i < STOCK.length; i++) {
      if (sold.indexOf(i) !== -1 || !STOCK[i].mesh) continue;
      var dx = STOCK[i].x - pp.pos.x, dz = STOCK[i].z - pp.pos.z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function isPhoneLike() {
    if (typeof window === 'undefined') return false;
    if (window.innerWidth < 761) return true;
    return (navigator.maxTouchPoints || 0) > 0;
  }

  /* Public hint for the HUD's phone Buy button and the hint line: null
     when no unsold car is in reach, else the car, its price and why a
     buy would fail right now (reason null = can buy). */
  function hint() {
    if (!built) return null;
    var pp = playerPos();
    if (!pp) return null;
    var i = nearestStock(pp);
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
    hintEl.className = 'shop-msg';   /* existing HUD style, no css edit */
    document.body.appendChild(hintEl);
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
    var i = nearestStock(pp);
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
    /* the bought car joins the parked-car data flagged owned: the
       existing enter path (F) drives it away and reports no theft */
    var entry = { edgeId: 'dealership', t: i, x: s.x, z: s.z,
      rotationY: s.rotationY, model: s.model, owned: true };
    if (s.variant !== undefined) entry.variant = s.variant;
    if (RC.data && RC.data.parkedCars && typeof RC.data.parkedCars.push === 'function') {
      RC.data.parkedCars.push(entry);
    }
    sold.push(i);
    toast('Bought for $' + s.price + ' — press F to drive it away');
    if (RC.audio && typeof RC.audio.click === 'function') {
      try { RC.audio.click(); } catch (e) { /* a broken sound never blocks */ }
    }
    return true;
  }

  function update() {
    if (!built && !build()) return;
    var keys = (RC.data && RC.data.inputMap && RC.data.inputMap.keys) || {};
    interactCode = (keys.interact && keys.interact[0]) || 'KeyE';
    var input = RC.core && RC.core.input;
    var down = !!(input && input.keys && input.keys[interactCode]);
    if (down && !prevInteract) tryBuy();
    prevInteract = down;
    /* hint line / toast result, re-rendered every frame */
    var h = hint();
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
    update: update,
    hint: hint,
    stock: STOCK
  };
})()