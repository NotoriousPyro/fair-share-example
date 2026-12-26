/* Toy Trains — the drive. Builds the view for a track, runs the train and
   handles loading at the depot and delivering to houses when the train
   stops. Conventions shared with the other modules:
   - a piece mesh sits at TT.engine.worldOf(x, z) with
     mesh.rotation.y = -rot * PI / 2 (rot turns clockwise seen from above);
   - TT.pieces.train() returns a group whose children are the engine and the
     two wagons; each child is placed with TT.train.worldPos / wagonPos;
   - a house group holds a child named 'flag'; serving the house raises it;
   - the buffer stop mesh is turned to face the train (angle + PI). */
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

    var eng = TT.engine.init(container);
    var scene = eng.scene;
    var dom = eng.renderer.domElement;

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

    /* ----- meshes ----- */
    function pieceMesh(piece) {
      var m;
      if (piece.type === 'straight') m = TT.pieces.straight();
      else if (piece.type === 'curve') m = TT.pieces.curve();
      else m = TT.pieces.junction(piece.state);
      var w = TT.engine.worldOf(piece.x, piece.z);
      m.position.set(w.x, 0, w.z);
      m.rotation.y = -piece.rot * Math.PI / 2;
      return m;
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
      var order = ['E', 'S', 'W', 'N'];
      for (var i = 0; i < order.length; i++) {
        if (TT.track.next(track, x, z, order[i])) return order[i];
      }
      return 'E';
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
      scene.add(consist);
      vehicles = consist.children.slice();
    }
    function positionConsist() {
      if (!train || !vehicles.length) return;
      var p = TT.train.worldPos(train);
      vehicles[0].position.set(p.x, 0, p.z);
      vehicles[0].rotation.y = p.angle;
      for (var i = 1; i < vehicles.length; i++) {
        var wp = TT.train.wagonPos(train, i - 1);
        vehicles[i].position.set(wp.x, 0, wp.z);
        vehicles[i].rotation.y = wp.angle;
      }
    }

    /* ----- buffer stop and hint ----- */
    function showBuffer() {
      hideBuffer();
      var p = TT.train.worldPos(train);
      bufferMesh = TT.pieces.bufferStop();
      bufferMesh.position.set(p.x, 0, p.z);
      bufferMesh.rotation.y = p.angle + Math.PI;
      scene.add(bufferMesh);
      if (cb.onHint) cb.onHint('The track ends here — lay more track, or tap a junction to switch it.');
    }
    function hideBuffer() {
      if (bufferMesh) { scene.remove(bufferMesh); bufferMesh = null; }
      if (cb.onHint) cb.onHint(null);
    }

    /* ----- loading and delivering, on STOP ----- */
    function stopCheck() {
      if (!train || won) return;
      var x = train.x, z = train.z;
      if (depot && x === depot.x && z === depot.z) {
        if (TT.train.load(train)) TT.sound.clunk();
        return;
      }
      for (var i = 0; i < houses.length; i++) {
        var h = houses[i];
        if (h.x === x && h.z === z && !served[i]) {
          if (TT.train.aboard(train) > 0) {
            TT.train.unload(train);
            served[i] = true;
            servedCount++;
            raiseFlag(houseMeshes[i]);
            TT.sound.ding();
            if (levelId && servedCount >= houses.length) doWin();
          }
          return;
        }
      }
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
    function frame(dt) {
      if (destroyed) return;
      if (!building && !won && train) {
        var events = TT.train.update(train, track, dt);
        for (var i = 0; i < events.length; i++) {
          if (events[i].type === 'enter') hideBuffer();
          else if (events[i].type === 'buffer') { showBuffer(); stopCheck(); }
        }
        if (started) elapsed += dt;
        if (train.speed > 0) TT.sound.chug(true, train.speed);
        else TT.sound.chug(false);
        positionConsist();
        TT.engine.follow(TT.train.worldPos(train));
      }
      TT.engine.render();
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
      if (train.speed === 0) {
        TT.sound.chug(false);
        stopCheck();
      }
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
      if (pieceMeshes[k]) scene.remove(pieceMeshes[k]);
      var m = pieceMesh(piece);
      pieceMeshes[k] = m;
      scene.add(m);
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
      TT.engine.overview(track.cols, track.rows);
      var tools = levelId
        ? ['straight', 'curve', 'junction', 'erase']
        : ['straight', 'curve', 'junction', 'depot', 'house', 'erase'];
      if (cb.onHint) cb.onHint('Tap Done when the track is ready to drive again.');
      builderHandle = TT.builder.open(container, track, { tools: tools, allowFixedEdits: false }, {
        onChange: function () {
          syncPieces();
          syncScenery();
        },
        onExit: function () {
          if (builderHandle) { builderHandle.destroy(); builderHandle = null; }
          building = false;
          if (cb.onHint) cb.onHint(null);
          if (!destroyed && train) TT.engine.follow(TT.train.worldPos(train));
        }
      });
    }
    function state() {
      return {
        speed: train ? train.speed : 0,
        aboard: train ? TT.train.aboard(train) : 0,
        served: servedCount,
        houses: houses.length,
        elapsed: Math.round(elapsed * 10) / 10,
        x: train ? train.x : -1,
        z: train ? train.z : -1
      };
    }
    function destroy() {
      if (destroyed) return;
      destroyed = true;
      TT.engine.stopLoop();
      TT.sound.chug(false);
      dom.removeEventListener('click', onTap);
      if (builderHandle) { builderHandle.destroy(); builderHandle = null; }
      if (cb.onExit) cb.onExit();
    }

    /* ----- go ----- */
    syncPieces();
    syncScenery();
    placeTrain();
    buildConsist();
    positionConsist();
    TT.engine.overview(track.cols, track.rows);
    dom.addEventListener('click', onTap);
    TT.engine.startLoop(frame);
    stopCheck(); // the train starts stopped at the depot, so parcels load

    return {
      go: go, stop: stop, faster: faster, slower: slower,
      whistle: whistle, switchAt: switchAt, build: build,
      state: state, destroy: destroy
    };
  }

  return { start: start };
})();
