/* Real Car — js/missions.js: the intro hospital run and the three
 * starter quests, with road-edge markers and stop triggers.
 *
 * RC.missions = { init(scene), startRound(), stopRound(),
 *   update(dt, carState), isActive(), getMarker(), getObjective(),
 *   restartActive() }
 *
 * Consumed by the shell (js/app.js): init at boot, startRound on every
 * round start, stopRound when the menu opens, update(dt, carState)
 * every play frame. Consumed by the HUD (js/hud.js): getMarker()
 * feeds the minimap mission dot, isActive() gates it, getObjective()
 * feeds the objective line. All three are polled, so this module never
 * pushes into the HUD and script order never matters.
 *
 * Canon: player texts and flow rules from mission-texts.md (data in
 * RC.data.missions), spots and radii from map-layout.md sec.9 (data in
 * RC.data.pois), the ambulance route from map-layout.md sec.10 (node
 * ids resolved against RC.world.graph at runtime).
 *
 * Intro run: while the intro has not been seen and the player drives
 * (app state 'play'), the hospital marker shows and the objective line
 * reads the card-4 text. Entering the hospital radius at ANY speed
 * raises card 5 as a standalone vignette: the live world is hidden, a
 * vignette camera built from RC.data.introScenes looks at the hospital
 * prop on its own ground, so nothing is coplanar with the live world,
 * and the card text shows over it. Dismissing the card (click, tap,
 * Space or Enter) marks the intro seen, saves, unlocks the starter
 * quests and returns to free roam. The card player for cards 1-4 is
 * js/intro.js.
 *
 * Starter quests (Special Delivery, Station Fare, Ambulance Escort):
 * after the intro is seen, the three giver markers show. Stopping
 * below 5 km/h with the car center inside a giver radius opens its
 * card (title, giver, objective); Start begins the quest and shows the
 * destination marker. One quest active at a time, replayable, no fail
 * state. Passing shows RC.app.showPassed with the canon success text
 * and saves completion (RC.save.markQuestCompleted); Continue returns
 * to free roam. restartActive() re-arms the active quest for the pause
 * menu Restart wiring.
 *
 * Ambulance Escort: on start, an ambulance (RC.models.vehicles.
 * ambulance) drives the sec.10 node route hospital -> clinic one way
 * (node ids from RC.data.routes.ambulanceRoute). If the player falls
 * more than 60 m behind, it waits at the next turn. Success is a
 * reach: the player and the ambulance both inside the clinic marker,
 * at any speed.
 *
 * Markers: a ground ring plus a thin light column at the POI, amber
 * for givers and the intro target, green for the active destination.
 * The racing finish gate of the old skeleton is gone: no laps, no
 * rounds counter, no RC.app.onRoundComplete call.
 *
 * Conventions: classic script, self-registers on window.RC, THREE and
 * DOM touched only inside function bodies, file:// safe, no external
 * assets. Meters, +Y up, north = -Z.
 */
window.RC = window.RC || {};
RC.missions = (function () {
  'use strict';

  var STOP_KMH = 5;        /* quest markers trigger on stop, canon */
  var FOLLOW_M = 60;      /* ambulance escort follow distance, canon */
  var AMB_SPEED = 11;     /* m/s, about 40 km/h */
  var MARKER_Y = 0.06;    /* above road paint (0.03) and ribbons (0.02) */
  var COLOR_GIVER = 0xffb84d;
  var COLOR_DEST = 0x7ddf7d;

  /* Ambulance Escort route, map-layout.md sec.10: hospital marker,
     then these graph nodes in order, then the clinic marker. Fallback
     for when RC.data.routes.ambulanceRoute is absent. */
  var ESCORT_NODES = ['C33', 'C32', 'C31', 'C41', 'C51', 'C52', 'C53',
    'N9', 'N10', 'N20', 'N21', 'N22', 'N7', 'N6', 'N2'];

  var scene = null;
  var markers = {};        /* poiId -> THREE.Group, built lazily */
  var cardEl = null;       /* quest card overlay */
  var cardTitle = null;
  var cardGiver = null;
  var cardObjective = null;
  var activeQuest = null;  /* quest data while a quest runs */
  var cardQuest = null;    /* quest whose card is open */
  var card5 = null;        /* card-5 vignette state while it shows */
  var lastState = null;    /* app state at the last update, for refreshes */
  var ambulance = null;    /* { mesh, pts, idx, x, z, heading, arrived } */

  function data() {
    return (RC.data && RC.data.missions) || null;
  }

  function pois() {
    return (RC.data && RC.data.pois) || null;
  }

  function introSeen() {
    return !!(RC.save && RC.save.load && RC.save.load().introSeen);
  }

  function appState() {
    return (RC.app && typeof RC.app.getState === 'function') ?
      RC.app.getState() : null;
  }

  function carPos() {
    return (RC.car && RC.car.state && RC.car.state.pos) || null;
  }

  function cardText(i) {
    var d = data();
    var cards = d && d.intro && d.intro.cards;
    return cards && cards[i] ? cards[i].text : '';
  }

  function quests() {
    var d = data();
    return (d && d.quests) || [];
  }

  function inside(pos, poi) {
    if (!pos || !poi || typeof poi.radius !== 'number') return false;
    var dx = pos.x - poi.x, dz = pos.z - poi.z;
    return dx * dx + dz * dz <= poi.radius * poi.radius;
  }

  function kmh(carState) {
    return Math.abs(carState.speed || 0) * 3.6;
  }

  /* ---------- markers ---------- */

  function markerColor(poiId) {
    return (poiId === 'blueHouse' || poiId === 'airport' || poiId === 'clinic') ?
      COLOR_DEST : COLOR_GIVER;
  }

  function buildMarker(poiId) {
    var p = pois() && pois()[poiId];
    if (!p || !scene) return null;
    var color = markerColor(poiId);
    var g = new THREE.Group();
    var ring = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.5, 32),
      new THREE.MeshBasicMaterial({
        color: color, transparent: true, opacity: 0.9, side: THREE.DoubleSide
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = MARKER_Y;
    g.add(ring);
    var beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 5, 8),
      new THREE.MeshBasicMaterial({
        color: color, transparent: true, opacity: 0.28
      })
    );
    beam.position.y = 2.5;
    g.add(beam);
    g.position.set(p.x, 0, p.z);
    g.visible = false;
    scene.add(g);
    return g;
  }

  function showMarker(poiId) {
    if (!markers[poiId]) markers[poiId] = buildMarker(poiId);
    if (markers[poiId]) markers[poiId].visible = true;
  }

  function hideAllMarkers() {
    for (var id in markers) {
      if (markers[id]) markers[id].visible = false;
    }
  }

  /* Which markers show right now, as poi ids. Mirrors getMarker(). */
  function visiblePois() {
    var st = appState();
    if (card5) return [];
    if (!introSeen()) {
      return st === 'play' ? ['hospital'] : [];
    }
    if (activeQuest) return [activeQuest.destination];
    if (cardQuest) return [cardQuest.giver];
    return ['shop', 'station', 'hospital'];
  }

  function refreshMarkers() {
    hideAllMarkers();
    var list = visiblePois();
    for (var i = 0; i < list.length; i++) showMarker(list[i]);
  }

  /* ---------- HUD polls ---------- */

  function getObjective() {
    if (card5) return '';
    if (!introSeen()) {
      return appState() === 'play' ? cardText(3) : '';
    }
    if (activeQuest) return activeQuest.objectiveText;
    if (cardQuest) return cardQuest.objectiveText;
    return '';
  }

  function getMarker() {
    var list = visiblePois();
    if (!list.length) return null;
    var p = pois();
    if (!p) return null;
    if (activeQuest || cardQuest || !introSeen()) {
      var id = list[0];
      return p[id] ? { x: p[id].x, z: p[id].z } : null;
    }
    /* givers: nearest to the car */
    var car = carPos();
    var best = null, bestD = Infinity;
    for (var i = 0; i < list.length; i++) {
      var q = p[list[i]];
      if (!q) continue;
      var dx = q.x - (car ? car.x : 0), dz = q.z - (car ? car.z : 0);
      var d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = q; }
    }
    return best ? { x: best.x, z: best.z } : null;
  }

  function isActive() {
    return visiblePois().length > 0;
  }

  /* ---------- quest card overlay ---------- */

  function buildCard() {
    if (cardEl || typeof document === 'undefined') return;
    cardEl = document.createElement('div');
    cardEl.className = 'overlay';
    cardEl.id = 'quest-card';
    cardEl.style.display = 'none';
    var box = document.createElement('div');
    box.className = 'menu-box';
    cardTitle = document.createElement('h1');
    cardTitle.className = 'title';
    cardGiver = document.createElement('p');
    cardGiver.className = 'subtitle';
    cardObjective = document.createElement('p');
    cardObjective.className = 'help';
    var btn = document.createElement('button');
    btn.className = 'big-btn';
    btn.id = 'quest-start';
    btn.type = 'button';
    btn.textContent = 'Start';
    btn.addEventListener('click', function () {
      if (cardQuest) startQuest(cardQuest);
    });
    box.appendChild(cardTitle);
    box.appendChild(cardGiver);
    box.appendChild(cardObjective);
    box.appendChild(btn);
    cardEl.appendChild(box);
    document.body.appendChild(cardEl);
    window.addEventListener('keydown', function (e) {
      if (!cardQuest) return;
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        startQuest(cardQuest);
      }
    });
  }

  function openCard(quest) {
    buildCard();
    if (!cardEl) return;
    cardQuest = quest;
    cardTitle.textContent = quest.title;
    cardGiver.textContent = quest.giverName;
    cardObjective.textContent = quest.objectiveText;
    cardEl.style.display = 'flex';
    refreshMarkers();
  }

  function closeCard() {
    cardQuest = null;
    if (cardEl) cardEl.style.display = 'none';
  }

  /* ---------- card 5: standalone vignette ---------- */

  function vignetteData() {
    var scenes = RC.data && RC.data.introScenes;
    return scenes && scenes[4] ? scenes[4] : null;
  }

  function buildVignetteProp(p) {
    var parts = String(p.model).split('.');
    var coll = RC.models && RC.models[parts[0]];
    var fn = coll && coll[parts[1]];
    if (typeof fn !== 'function') return null;
    var obj = p.variant !== undefined ? fn(p.variant) : fn();
    if (!obj) return null;
    obj.position.set(p.x, 0, p.z);
    obj.rotation.y = p.rotationY || 0;
    return obj;
  }

  /* Card 5 shows as its own isolated scene: every non-light child of
     the core scene is hidden, a vignette camera built from the data
     looks at the hospital prop on the vignette's own ground, and the
     app is put in the intro state so nothing in the live world updates
     underneath. Dismissed by input (click, tap, Space, Enter). */
  function showCard5() {
    if (card5 || !scene || typeof THREE === 'undefined' ||
        typeof document === 'undefined') return;
    var d = vignetteData();
    if (!d || !d.camera || !d.camera.pos || !d.camera.target) return;
    var st = {
      vigGroup: null, vigCamera: null, savedCamera: null,
      hidden: [], cardEl: null, listeners: []
    };
    card5 = st;

    if (RC.app && typeof RC.app.setState === 'function') {
      try { RC.app.setState('intro'); } catch (e) {}
    }
    if (RC.hud && typeof RC.hud.show === 'function') RC.hud.show(false);
    refreshMarkers();

    var kids = scene.children.slice();
    for (var i = 0; i < kids.length; i++) {
      var c = kids[i];
      if (c.isLight) continue;
      st.hidden.push({ obj: c, visible: c.visible });
      c.visible = false;
    }

    var g = new THREE.Group();
    g.name = 'mission-vignette';
    var t = d.camera.target;
    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(t.x, 0, t.z);
    ground.receiveShadow = true;
    g.add(ground);
    var props = d.props || [];
    for (var k = 0; k < props.length; k++) {
      var obj = buildVignetteProp(props[k]);
      if (obj) g.add(obj);
    }
    scene.add(g);
    st.vigGroup = g;

    var renderer = RC.core && RC.core.renderer;
    var w = renderer && renderer.domElement ? renderer.domElement.clientWidth : window.innerWidth;
    var h = renderer && renderer.domElement ? renderer.domElement.clientHeight : window.innerHeight;
    st.vigCamera = new THREE.PerspectiveCamera(62, (w || 1) / (h || 1), 0.1, 700);
    st.vigCamera.position.set(d.camera.pos.x, d.camera.pos.y, d.camera.pos.z);
    st.vigCamera.lookAt(t.x, t.y, t.z);
    st.savedCamera = RC.camera ? RC.camera.camera : null;
    if (RC.camera) RC.camera.camera = st.vigCamera;
    if (RC.core && typeof RC.core.onResize === 'function') {
      RC.core.onResize(function () {
        if (!card5 || !card5.vigCamera) return;
        var r = RC.core.renderer;
        var cw = r && r.domElement ? r.domElement.clientWidth : window.innerWidth;
        var ch = r && r.domElement ? r.domElement.clientHeight : window.innerHeight;
        card5.vigCamera.aspect = (cw || 1) / (ch || 1);
        card5.vigCamera.updateProjectionMatrix();
      });
    }

    var cards = data() && data().intro && data().intro.cards;
    var c5 = cards && cards[4] ? cards[4] : { title: '', text: '' };
    var el = document.createElement('div');
    el.id = 'mission-card5';
    el.style.cssText = 'position:fixed;left:50%;bottom:8%;' +
      'transform:translateX(-50%);max-width:82%;' +
      'background:rgba(10,12,16,0.72);color:#f2f2ee;padding:14px 20px;' +
      'border-radius:10px;text-align:center;z-index:40;pointer-events:none';
    var title = document.createElement('div');
    title.style.cssText = 'font:bold 20px sans-serif;margin-bottom:6px';
    title.textContent = c5.title || '';
    var body = document.createElement('div');
    body.style.cssText = 'font:15px sans-serif;line-height:1.45';
    body.textContent = c5.text || '';
    var hint = document.createElement('div');
    hint.style.cssText = 'font:italic 12px sans-serif;opacity:0.75;margin-top:10px';
    hint.textContent = 'Click, tap, Space or Enter to continue';
    el.appendChild(title);
    el.appendChild(body);
    el.appendChild(hint);
    document.body.appendChild(el);
    st.cardEl = el;

    var onInput = function (e) {
      if (!card5) return;
      if (e && e.type === 'keydown') {
        if (e.code !== 'Space' && e.code !== 'Enter' &&
            e.key !== ' ' && e.key !== 'Enter') return;
        if (e.preventDefault) e.preventDefault();
      }
      dismissCard5();
    };
    window.addEventListener('click', onInput);
    window.addEventListener('keydown', onInput);
    st.listeners.push(['click', onInput], ['keydown', onInput]);
  }

  /* Restores the live world and camera; no save side effects. */
  function cleanupCard5() {
    var st = card5;
    if (!st) return;
    card5 = null;
    for (var i = 0; i < st.listeners.length; i++) {
      window.removeEventListener(st.listeners[i][0], st.listeners[i][1]);
    }
    if (st.cardEl && st.cardEl.parentNode) {
      st.cardEl.parentNode.removeChild(st.cardEl);
    }
    if (st.vigGroup) {
      st.vigGroup.traverse(function (o) {
        if (o.geometry && o.geometry.dispose) o.geometry.dispose();
        if (o.material) {
          var mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach(function (m) { if (m && m.dispose) m.dispose(); });
        }
      });
      if (st.vigGroup.parent) st.vigGroup.parent.remove(st.vigGroup);
    }
    for (var j = 0; j < st.hidden.length; j++) {
      st.hidden[j].obj.visible = st.hidden[j].visible;
    }
    if (RC.camera && st.savedCamera) RC.camera.camera = st.savedCamera;
  }

  /* Card-5 dismiss: save the intro as seen, unlock the givers, resume. */
  function dismissCard5() {
    if (!card5) return;
    cleanupCard5();
    if (RC.save && typeof RC.save.markIntroSeen === 'function') {
      RC.save.markIntroSeen();
    }
    refreshMarkers();
    if (RC.app && typeof RC.app.setState === 'function') {
      try { RC.app.setState('play'); } catch (e) {}
    }
  }

  /* ---------- ambulance escort ---------- */

  function escortNodeIds() {
    var r = RC.data && RC.data.routes;
    var ids = r && r.ambulanceRoute;
    return (ids && ids.length) ? ids : ESCORT_NODES;
  }

  function escortWaypoints() {
    var p = pois();
    var graph = RC.world && RC.world.graph;
    if (!p || !graph || !graph.nodes) return null;
    var ids = escortNodeIds();
    var pts = [{ x: p.hospital.x, z: p.hospital.z }];
    for (var i = 0; i < ids.length; i++) {
      var n = graph.nodes[ids[i]];
      if (!n) return null;
      pts.push({ x: n.x, z: n.z });
    }
    pts.push({ x: p.clinic.x, z: p.clinic.z });
    return pts;
  }

  function spawnAmbulance() {
    despawnAmbulance();
    var pts = escortWaypoints();
    if (!pts || !scene || !RC.models || !RC.models.vehicles ||
        typeof RC.models.vehicles.ambulance !== 'function') return;
    var mesh = RC.models.vehicles.ambulance();
    mesh.name = 'quest-ambulance';
    mesh.position.set(pts[0].x, 0, pts[0].z);
    scene.add(mesh);
    ambulance = {
      mesh: mesh, pts: pts, idx: 1,
      x: pts[0].x, z: pts[0].z, heading: 0, arrived: false, holding: false
    };
    syncAmbulance(pts[1]);
  }

  function despawnAmbulance() {
    if (ambulance && ambulance.mesh && scene) {
      scene.remove(ambulance.mesh);
    }
    ambulance = null;
  }

  function syncAmbulance(target) {
    if (!ambulance) return;
    if (target) {
      var dx = target.x - ambulance.x, dz = target.z - ambulance.z;
      if (dx * dx + dz * dz > 0.0001) {
        /* models face -Z at rotationY 0; forward = (-sin h, -cos h) */
        ambulance.heading = Math.atan2(-dx, -dz);
      }
    }
    ambulance.mesh.position.set(ambulance.x, 0, ambulance.z);
    ambulance.mesh.rotation.y = ambulance.heading;
  }

  function updateAmbulance(dt, car) {
    var a = ambulance;
    if (!a || a.arrived) return;
    var target = a.pts[a.idx];
    var dx = target.x - a.x, dz = target.z - a.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    var step = AMB_SPEED * dt;
    var playerDist = car ?
      Math.sqrt((car.x - a.x) * (car.x - a.x) + (car.z - a.z) * (car.z - a.z)) : 0;
    /* the wait rule applies only when the player falls BEHIND: a player
       ahead of the ambulance never stalls the escort */
    var fx = -Math.sin(a.heading), fz = -Math.cos(a.heading);
    var behind = car ? (car.x - a.x) * fx + (car.z - a.z) * fz < 0 : false;
    var far = playerDist > FOLLOW_M && behind;

    if (a.holding) {
      /* waiting at the turn for the player to catch up */
      if (far) return;
      a.holding = false;
    }
    if (d <= step || d < 0.01) {
      a.x = target.x;
      a.z = target.z;
      a.idx++;
      if (a.idx >= a.pts.length) {
        a.arrived = true;
        syncAmbulance(null);
        return;
      }
      if (far) {
        /* reached the next turn while the player is far behind: wait here */
        a.holding = true;
        syncAmbulance(null);
        return;
      }
      syncAmbulance(a.pts[a.idx]);
      return;
    }
    a.x += dx / d * step;
    a.z += dz / d * step;
    syncAmbulance(target);
  }

  function ambulanceInside(poi) {
    if (!ambulance || !poi) return false;
    var dx = ambulance.x - poi.x, dz = ambulance.z - poi.z;
    return dx * dx + dz * dz <= poi.radius * poi.radius;
  }

  /* ---------- quest flow ---------- */

  function startQuest(quest) {
    closeCard();
    activeQuest = quest;
    if (quest.id === 'ambulanceEscort') spawnAmbulance();
    refreshMarkers();
  }

  function passQuest() {
    var quest = activeQuest;
    if (!quest) return;
    activeQuest = null;
    despawnAmbulance();
    if (RC.save && typeof RC.save.markQuestCompleted === 'function') {
      RC.save.markQuestCompleted(quest.id);
    }
    refreshMarkers();
    if (RC.app && typeof RC.app.showPassed === 'function') {
      RC.app.showPassed(quest.successText);
    }
  }

  function restartActive() {
    if (cardQuest) {
      closeCard();
      refreshMarkers();
      return;
    }
    if (!activeQuest) return;
    if (activeQuest.id === 'ambulanceEscort') spawnAmbulance();
    refreshMarkers();
  }

  /* ---------- shell lifecycle ---------- */

  function init(sc) {
    scene = sc || null;
    buildCard();
  }

  function startRound() {
    activeQuest = null;
    cardQuest = null;
    cleanupCard5();
    lastState = null;
    despawnAmbulance();
    closeCard();
    refreshMarkers();
  }

  function stopRound() {
    activeQuest = null;
    cardQuest = null;
    cleanupCard5();
    lastState = null;
    despawnAmbulance();
    closeCard();
    hideAllMarkers();
  }

  function update(dt, carState) {
    if (!scene || !carState) return;
    var st = appState();
    if (st !== 'play') return;
    if (st !== lastState) {
      /* the play state was entered outside this module (round start,
         intro handoff, pass dismissal): re-evaluate the markers */
      lastState = st;
      refreshMarkers();
    }
    var car = carState.pos;
    var speed = kmh(carState);
    var p = pois();
    if (!p) return;

    /* intro hospital run: entering the radius at any speed raises the
       card-5 vignette (reach trigger); the vignette puts the app in
       the intro state, so this loop stops running until dismissal */
    if (!introSeen()) {
      if (!card5 && inside(car, p.hospital)) showCard5();
      return;
    }

    /* quest card: driving away without choosing closes it */
    if (cardQuest) {
      var gp = p[cardQuest.giver];
      if (!inside(car, gp)) {
        closeCard();
        refreshMarkers();
      }
      return;
    }

    if (activeQuest) {
      var dest = p[activeQuest.destination];
      if (activeQuest.id === 'ambulanceEscort') {
        updateAmbulance(dt, car);
        /* success is a reach: player and ambulance both inside the
           clinic marker, at any speed */
        if (inside(car, dest) && ambulanceInside(dest)) passQuest();
        return;
      }
      if (speed < STOP_KMH && inside(car, dest)) passQuest();
      return;
    }

    /* givers: stop inside one to open its card */
    var list = quests();
    for (var i = 0; i < list.length; i++) {
      var q = list[i];
      if (speed < STOP_KMH && inside(car, p[q.giver])) {
        openCard(q);
        return;
      }
    }
  }

  return {
    init: init,
    startRound: startRound,
    stopRound: stopRound,
    update: update,
    isActive: isActive,
    getMarker: getMarker,
    getObjective: getObjective,
    restartActive: restartActive
  };
})();
