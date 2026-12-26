/* Toy Trains — the drive. Runs the train on a track, loads parcels at the
   depot and delivers them to houses when the train stops, and shows the win
   when every house is served.
   The 3D engine is a singleton owned by the app: this module never calls
   TT.engine.init and never destroys it. It clears the scene on entry, builds
   its meshes into TT.engine.scene, and stops its loop on exit; all state
   lives here, not in the scene, so a rebuild after building is safe.
   Conventions pinned with the other modules:
   - every track-piece mesh is placed through TT.pieces.place(mesh, piece)
     (position via TT.engine.worldOf, rotation.y = -rot * PI/2, fixed flag);
   - TT.pieces.train() returns a group whose children are the engine and the
     two wagons; each child is added to the scene individually and placed
     every frame via TT.train.worldPos / wagonPos at height RAIL_TOP;
   - a house group holds a child named 'flag'; serving the house raises it;
   - junction meshes expose setState(state) to re-highlight in place;
   - on STOP at a shared depot+house cell the game delivers first, then loads;
     loading and delivering happen only on a player STOP tap, never on a
     buffer stop. */
window.TT = window.TT || {};
TT.game = (function () {
  'use strict';

  function start(container, spec, cb) {
    cb = cb || {};
    var track = spec.track;
    var depot = spec.depot || track.depot || null;
    var houses = spec.houses || track.houses || [];
    var par = spec.par || 0;
    var levelId = spec.levelId || null;

    var scene = TT.engine.scene;
    var dom = (TT.engine.renderer && TT.engine.renderer.domElement) || container;
    var RAIL_TOP = (TT.pieces.RAIL_TOP != null) ? TT.pieces.RAIL_TOP : 0;

    var pieceMeshes = {};
    var depotMesh = null;
    var houseMeshes = [];
    var bufferMesh = null;
    var vehicles = [];

    var train = null;
    var served = houses.map(function () { return false; });
    var servedCount = 0;
    var elapsed = 0;
    var started = false;
    var building = false;
    var won = false;
    var destroyed = false;
    var builderHandle = null;
    var builderCb = null;

    function clearScene() {
      if (TT.engine.clearScene) TT.engine.clearScene();
      else if (scene && scene.children) {
        scene.children.slice().forEach(function (m) { scene.remove(m); });
      }
    }

    /* ----- meshes ----- */
    function placePiece(mesh, piece) {
      if (TT.pieces.place) TT.pieces.place(mesh, piece);
      else {
        var w = TT.engine.worldOf(piece.x, piece.z);
        mesh.position.set(w.x, 0, w.z);
        mesh.rotation.y = -piece.rot * Math.PI / 2;
        if (mesh.userData) mesh.userData.__ttFixed = !!piece.fixed;
      }
      if (piece.fixed && TT.pieces.tintFixed) TT.pieces.tintFixed(mesh);
      return mesh;
    }
    function pieceMesh(piece) {
      var m;
      if (piece.type === 'straight') m = TT.pieces.straight();
      else if (piece.type === 'curve') m = TT.pieces.curve();
      else m = TT.pieces.junction(piece.state);
      return placePiece(m, piece);
    }
    function syncPieces() {
      Object.keys(pieceMeshes).forEach(function (k) { scene.remove(pieceMeshes[k]); });
      pieceMeshes = {};
      Object.keys(track.pieces).forEach(function (k) {
        var m = pieceMesh(track.pieces[k]);
        pieceMeshes[k] = m;
        scene.add(m);
      });
    }
    function raiseFlag(houseMesh) {
      if (!houseMesh) return;
      var f = houseMesh.getObjectByName ? houseMesh.getObjectByName('flag') : null;
      if (f) f.position.y += 0.7;
    }
    function syncScenery() {
      if (depotMesh) { scene.remove(depotMesh); depotMesh = null; }
      houseMeshes.forEach(function (m) { scene.remove(m); });
      houseMeshes = [];
      if (depot) {
        depotMesh = TT.pieces.depot();
        var w = TT.engine.worldOf(depot.x, depot.z);
        depotMesh.position.set(w.x, 0, w.z);
        scene.add(depotMesh);
      }
      houses.forEach(function (h, i) {
        var m = TT.pieces.house(h.color);
        var w = TT.engine.worldOf(h.x, h.z);
        m.position.set(w.x, 0, w.z);
        scene.add(m);
        houseMeshes.push(m);
        if (served[i]) raiseFlag(m);
      });
    }

    /* ----- the train ----- */
    function firstPieceCell() {
      for (var z = 0; z < track.rows; z++) {
        for (var x = 0; x < track.cols; x++) {
          if (TT.track.get(track, x, z)) return { x: x, z: z };
        }
      }
      return null;
    }
    function facingDir(x, z) {
      // the first edge (east first) the train can both stand on and leave by
      var piece = TT.track.get(track, x, z);
      var live = piece ? TT.track.edges(piece) : [];
      var order = ['E', 'S', 'W', 'N'];
      for (var i = 0; i < order.length; i++) {
        if (live.indexOf(order[i]) >= 0 && TT.track.next(track, x, z, order[i])) return order[i];
      }
      return live[0] || 'E';
    }
    function placeTrain() {
      var cell = null;
      if (depot && TT.track.get(track, depot.x, depot.z)) cell = { x: depot.x, z: depot.z };
      if (!cell) cell = firstPieceCell();
      if (!cell) cell = depot ? { x: depot.x, z: depot.z } : { x: 0, z: 0 };
      train = TT.train.create(track, cell.x, cell.z, facingDir(cell.x, cell.z));
    }
    function buildConsist() {
      var consist = TT.pieces.train();
      vehicles = consist.children.slice();
      vehicles.forEach(function (v) { scene.add(v); });
    }
    function positionConsist() {
      if (!train || !vehicles.length) return;
      var p = TT.train.worldPos(train);
      vehicles[0].position.set(p.x, RAIL_TOP, p.z);
      vehicles[0].rotation.y = p.angle;
      for (var i = 1; i < vehicles.length; i++) {
        var wp = TT.train.wagonPos(train, i - 1);
        vehicles[i].position.set(wp.x, RAIL_TOP, wp.z);
        vehicles[i].rotation.y = wp.angle;
      }
    }

    /* ----- buffer stop and hint ----- */
    /* one hint line at a time: the buffer hint wins, then the contextual
       driving hints, and nothing when there is nothing to say */
    var lastHint = null;
    function setHint(text) {
      if (text === lastHint) return;
      lastHint = text;
      if (cb.onHint) cb.onHint(text);
    }
    function bufferHint() {
      /* only mention junctions when the track actually has one */
      var hasJunction = false;
      Object.keys(track.pieces).forEach(function (k) {
        if (track.pieces[k].type === 'junction') hasJunction = true;
      });
      return hasJunction
        ? 'The track ends here — lay more track, or tap a junction to switch it.'
        : 'The track ends here — lay more track.';
    }
    function showBuffer() {
      hideBuffer();
      var p = TT.train.worldPos(train);
      bufferMesh = TT.pieces.bufferStop();
      bufferMesh.position.set(p.x, 0, p.z);
      bufferMesh.rotation.y = p.angle + Math.PI;
      scene.add(bufferMesh);
      setHint(bufferHint());
    }
    function hideBuffer() {
      if (bufferMesh) { scene.remove(bufferMesh); bufferMesh = null; }
      setHint(null);
    }
    /* contextual guidance while driving: empty wagons near the depot,
       parcels aboard near a house that still wants one */
    function nearCell(cx, cz, tx, tz) {
      return Math.abs(cx - tx) + Math.abs(cz - tz) <= 1;
    }
    function contextHint() {
      if (!train || train.speed <= 0) return null;
      var aboard = TT.train.aboard(train);
      var x = train.x, z = train.z;
      if (aboard > 0) {
        for (var i = 0; i < houses.length; i++) {
          var h = houses[i];
          if (!served[i] && nearCell(x, z, h.x, h.z)) {
            return 'Stop at the house to deliver the parcel';
          }
        }
      } else if (depot && servedCount < houses.length &&
                 nearCell(x, z, depot.x, depot.z)) {
        return 'Stop at the depot to load parcels';
      }
      return null;
    }

    /* ----- loading and delivering, on STOP ----- */
    function stopCheck() {
      if (!train || won) return;
      var x = train.x, z = train.z;
      // a house on this cell delivers first (it wants a parcel and one is aboard)
      for (var i = 0; i < houses.length; i++) {
        var h = houses[i];
        if (h.x === x && h.z === z && !served[i] && TT.train.aboard(train) > 0) {
          TT.train.unload(train);
          served[i] = true;
          servedCount++;
          raiseFlag(houseMeshes[i]);
          TT.sound.ding();
          break;
        }
      }
      // then the depot loads, with the room the delivery just freed;
      // load() takes one parcel per call, so fill the wagons (capacity 2)
      if (depot && x === depot.x && z === depot.z) {
        var loaded = 0;
        while (TT.train.load(train)) loaded++;
        if (loaded) TT.sound.clunk();
      }
      if (levelId && houses.length && servedCount >= houses.length) doWin();
    }
    function doWin() {
      won = true;
      TT.train.setSpeed(train, 0);
      TT.sound.chug(false);
      TT.sound.win();
      var stars = 1;
      if (par > 0) {
        if (elapsed <= par) stars = 3;
        else if (elapsed <= par * 2) stars = 2;
      }
      if (cb.onWin) cb.onWin({ time: Math.round(elapsed * 10) / 10, stars: stars });
    }

    /* ----- the frame loop ----- */
    /* the engine's startLoop already eases the camera and draws each
       frame, so this callback only advances the game: exactly one draw
       per frame */
    function frame(dt) {
      if (destroyed) return;
      if (!building && !won && train) {
        var events = TT.train.update(train, track, dt);
        for (var i = 0; i < events.length; i++) {
          if (events[i].type === 'enter') hideBuffer();
          else if (events[i].type === 'buffer') showBuffer(); // never loads/delivers
        }
        if (started) elapsed += dt;
        if (train.speed > 0) TT.sound.chug(true, train.speed);
        else TT.sound.chug(false);
        positionConsist();
        TT.engine.follow(TT.train.worldPos(train));
        /* the buffer hint wins; otherwise show the contextual driving hint */
        if (!bufferMesh) setHint(contextHint());
      }
    }

    /* ----- controls ----- */
    function go() {
      if (won || building || destroyed) return;
      if (train.speed === 0) TT.train.setSpeed(train, 1);
      started = true;
    }
    function stop() {
      if (won || building || destroyed) return;
      TT.train.setSpeed(train, 0);
      TT.sound.chug(false);
      stopCheck();
    }
    function faster() {
      if (won || building || destroyed) return;
      TT.train.setSpeed(train, Math.min(3, train.speed + 1));
    }
    function slower() {
      if (won || building || destroyed) return;
      TT.train.setSpeed(train, Math.max(0, train.speed - 1));
      if (train.speed === 0) TT.sound.chug(false);
    }
    function whistle() {
      if (won || destroyed) return;
      TT.sound.whistle();
    }
    function switchAt(x, z) {
      if (won || destroyed) return false;
      var piece = TT.track.get(track, x, z);
      if (!piece || piece.type !== 'junction') return false;
      TT.track.switchJunction(track, x, z);
      var k = TT.track.key(x, z);
      var m = pieceMeshes[k];
      if (m && m.setState) {
        m.setState(piece.state);
        /* setState restores the shared rail materials: re-grey a fixed
         * junction so it still reads as unmovable after the switch */
        if (piece.fixed && TT.pieces.tintFixed) TT.pieces.tintFixed(m);
      } else if (m) {
        scene.remove(m);
        var nm = pieceMesh(piece);
        pieceMeshes[k] = nm;
        scene.add(nm);
      }
      TT.sound.click();
      return true;
    }
    function onTap(ev) {
      if (building || won || destroyed) return;
      var cell = TT.engine.cellAt(ev.clientX, ev.clientY);
      if (!cell) return;
      var piece = TT.track.get(track, cell.x, cell.z);
      if (piece && piece.type === 'junction') switchAt(cell.x, cell.z);
    }
    function build() {
      if (won || building || destroyed) return;
      building = true;
      TT.train.setSpeed(train, 0);
      TT.sound.chug(false);
      hideBuffer();
      // pause: the builder clears the scene and opens on the same track
      TT.engine.stopLoop();
      var tools = levelId
        ? ['straight', 'curve', 'junction', 'erase']
        : ['straight', 'curve', 'junction', 'depot', 'house', 'erase'];
      builderCb = {
        onChange: function () {},
        onExit: function () {
          builderHandle = null;
          builderCb = null;
          if (destroyed) return;
          building = false;
          // the builder closed: clear, rebuild from this module's state, resume
          clearScene();
          syncPieces();
          syncScenery();
          buildConsist(); // clearScene detached the consist: add it back
          if (train) {
            var under = TT.track.get(track, train.x, train.z);
            var liveNow = under ? TT.track.edges(under) : [];
            if (liveNow.length && liveNow.indexOf(train.dir) < 0) train.dir = liveNow[0];
          }
          positionConsist();
          TT.engine.startLoop(frame);
          if (train) TT.engine.follow(TT.train.worldPos(train));
        }
      };
      builderHandle = TT.builder.open(container, track, { tools: tools, allowFixedEdits: false }, builderCb);
    }
    function state() {
      return {
        speed: train ? train.speed : 0,
        aboard: train ? TT.train.aboard(train) : 0,
        served: servedCount,
        houses: houses.length,
        elapsed: Math.round(elapsed * 10) / 10,
        x: train ? train.x : -1,
        z: train ? train.z : -1,
        building: building
      };
    }
    function destroy() {
      if (destroyed) return;
      destroyed = true;
      TT.engine.stopLoop();
      TT.sound.chug(false);
      dom.removeEventListener('click', onTap);
      if (builderCb) builderCb.onExit = null; // tearing down, not resuming
      if (builderHandle) { builderHandle.destroy(); builderHandle = null; }
      if (cb.onExit) cb.onExit();
    }

    /* ----- entry: clear the scene, build content, run the loop ----- */
    clearScene();
    syncPieces();
    syncScenery();
    placeTrain();
    buildConsist();
    positionConsist();
    TT.engine.overview(track.cols, track.rows);
    dom.addEventListener('click', onTap);
    TT.engine.startLoop(frame);
    // loading and delivering happen only on a player STOP tap (addendum 6)

    return {
      go: go, stop: stop, faster: faster, slower: slower,
      whistle: whistle, switchAt: switchAt, build: build,
      state: state, destroy: destroy
    };
  }

  return { start: start };
})();
