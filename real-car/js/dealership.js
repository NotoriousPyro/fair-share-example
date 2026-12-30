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
 * 5 km/h, no wanted stars, RC.save.spendWallet. Pass 1: fixed stock and
 * prices inline, no persistence across reloads (the wallet persists;
 * stock resets). Display cars are placed after world init, so they are
 * not in car.js's static obstacle list yet — driving through them is
 * possible until a later pass registers them. */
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
     rotationY 0, so facing -X is rotationY +PI/2 */
  var STOCK = [
    { model: 'vehicles.sedan', variant: 0x8c3a3a, price: PRICE_SEDAN,
      x: 122, z: -194, rotationY: Math.PI / 2 },
    { model: 'vehicles.van', price: PRICE_VAN,
      x: 122, z: -206, rotationY: Math.PI / 2 }
  ];

  var built = false;
  var sold = [];        /* stock indices already bought */
  var toastEl = null;
  var prevInteract = false;
  var interactCode = 'KeyE';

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
       player.js parkedMesh() finds one once its data entry exists */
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

  function toast(msg) {
    if (typeof document === 'undefined' || !document.body) return;
    if (toastEl && toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
    toastEl = document.createElement('div');
    toastEl.className = 'shop-msg';   /* existing HUD style, no css edit */
    toastEl.textContent = msg;
    document.body.appendChild(toastEl);
    setTimeout(function () {
      if (toastEl && toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
      toastEl = null;
    }, TOAST_MS);
  }

  function tryBuy() {
    var pp = playerPos();
    if (!pp) return false;
    if (!pp.onFoot && pp.speed * 3.6 >= STOP_KMH) return false;
    if (wantedStars() > 0) return false;   /* no buying with stars */
    var best = -1, bestD = BUY_RADIUS * BUY_RADIUS;
    for (var i = 0; i < STOCK.length; i++) {
      if (sold.indexOf(i) !== -1 || !STOCK[i].mesh) continue;
      var dx = STOCK[i].x - pp.pos.x, dz = STOCK[i].z - pp.pos.z;
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best === -1) return false;
    var s = STOCK[best];
    if (!RC.save || typeof RC.save.spendWallet !== 'function') return false;
    if (typeof RC.save.wallet === 'function' && RC.save.wallet() < s.price) {
      toast('Need $' + s.price + ' — wallet $' + RC.save.wallet());
      return false;
    }
    if (!RC.save.spendWallet(s.price)) return false;
    /* the bought car joins the parked-car data flagged owned: the
       existing enter path (F) drives it away and reports no theft */
    var entry = { edgeId: 'dealership', t: best, x: s.x, z: s.z,
      rotationY: s.rotationY, model: s.model, owned: true };
    if (s.variant !== undefined) entry.variant = s.variant;
    if (RC.data && RC.data.parkedCars && typeof RC.data.parkedCars.push === 'function') {
      RC.data.parkedCars.push(entry);
    }
    sold.push(best);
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
  }

  return {
    update: update,
    stock: STOCK
  };
})();
