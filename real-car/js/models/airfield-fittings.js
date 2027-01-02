/* Real Car — js/models/airfield-fittings.js: the glass and the stairs of the
 * airfield buildings as parts of the shared system — each pane and each
 * flight with a stable id, the actual level it stands at and the supports
 * that hold it, so a blow breaks the section it strikes and what loses its
 * support comes down. The shared machinery — the registry, the pane
 * reading, the carving, the clearing — is js/models/pane-fittings.js; this
 * module brings the airfield's own: the frame record turned with the model
 * inside its shell, the control tower's curved cab read as the sections
 * between its mullions, and the factories wrapped so every shell built
 * carries its panes.
 *
 * Wraps the factories of js/models/airport.js (load AFTER js/models/
 * airport-rooms.js, whose turn makes the shell the building, and AFTER
 * js/models/pane-fittings.js): every terminal and control tower built
 * carries its panes on userData.airfieldPanes (plain data, JSON-safe, so it
 * survives cloning, streaming and LAN), and its flights are read from the
 * premises plan js/shop-access.js sets, the same plan js/homes.js walks.
 *
 * RC.models.airfieldFittings
 *   .panes(shell)       the live pane records: { id, level, floor, supports,
 *                       shape, curved, mesh, gone }
 *   .struck(body, win, share)  the pane a blow landed on (win as
 *                       building-damage.js describes windows, share the part
 *                       of its glass the blow took) marked gone when glass
 *                       broke, its section cut out of the visible glass,
 *                       which keeps its material
 *   .clear(body)        every pane of body (all, when body is null) as built,
 *                       and the hangar fittings repair hangs back
 *   .owns(body)         whether the body is one of the three it answers for —
 *                       the terminal, the control tower and the hangar
 *   .giveWay(f)         the hangar fittings whose wall section a blast has
 *                       broken, dropped at once — read by building-damage.js
 *   .unseated(body, cuts)  the same, by the cuts it is worked through
 *   .bears(f, wall, z0, z1, y)  the shaft wall still carries that stretch —
 *                       read by js/building-damage.js floorsGiveWay, which
 *                       drops the landings and flights that lose it
 *
 * The tower's cab is one curved sheet; its eight sections sit between the
 * mullions js/models/airport.js stands, and a section comes out by angle, so
 * the glazing that survives stays transparent and the cabin stays in sight.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.airfieldFittings = (function () {
  'use strict';

  var fit = RC.models.paneFittings;
  var CAB_R = 3.2, CAB_H = 2, CAB_Y = 10.25, SECTIONS = 8;  /* as airport.js draws the cab */
  /* what of each pane goes on the shell as plain data */
  var FIELDS = ['id', 'kind', 'curved', 'x', 'y', 'z', 'nx', 'nz', 'w', 'h',
    'level', 'floor', 'supports', 'shape'];

  /* the frame record in the shell's frame: airport-rooms.js turns the model
     a quarter inside its shell, and a model point (x, z) sits at (z, -x) */
  function turned(record, size) {
    if (!record || !record.outline || !size) return record;
    var xs = record.outline.map(function (p) { return p[0]; });
    var zs = record.outline.map(function (p) { return p[1]; });
    var wide = Math.max.apply(null, xs) - Math.min.apply(null, xs);
    var deep = Math.max.apply(null, zs) - Math.min.apply(null, zs);
    /* already the shell's frame: the extents agree with the size */
    if (Math.abs(wide - size.x) < 0.01 && Math.abs(deep - size.z) < 0.01) return record;
    var out = JSON.parse(JSON.stringify(record));
    out.outline = record.outline.map(function (p) { return [p[1], -p[0]]; });
    if (record.columns) {
      out.columns = { x: record.columns.z.slice(),
        z: record.columns.x.map(function (v) { return -v; }).sort(function (a, b) { return a - b; }) };
    }
    return out;
  }

  /* the cab: one curved sheet, read as the sections between its mullions.
     The model stands turned a quarter in its shell, so its mullion at angle
     a sits at a - PI/2 in the shell's frame and the sections start there. */
  function cabPanes(shell, level, mesh, frame, into) {
    var at = fit.levelOf(frame.floors, CAB_Y - CAB_H / 2);
    var step = Math.PI * 2 / SECTIONS, start = -Math.PI / 2;
    for (var k = 0; k < SECTIONS; k++) {
      var a0 = start + k * step, a1 = a0 + step, mid = (a0 + a1) / 2;
      var nx = Math.cos(mid), nz = Math.sin(mid);
      var xs = [0, CAB_R * Math.cos(a0), CAB_R * Math.cos(a1), CAB_R * nx];
      var zs = [0, CAB_R * Math.sin(a0), CAB_R * Math.sin(a1), CAB_R * nz];
      into.push({ id: shell.name + '/cab' + k, kind: 'pane', curved: true,
        x: nx * CAB_R, y: CAB_Y, z: nz * CAB_R, nx: nx, nz: nz,
        w: 2 * CAB_R * Math.sin(step / 2), h: CAB_H, level: at.level, floor: at.floor,
        supports: ['mullion' + k, 'mullion' + ((k + 1) % SECTIONS), 'cab-floor'],
        shape: [Math.min.apply(null, xs), Math.max.apply(null, xs),
          CAB_Y - CAB_H / 2, CAB_Y + CAB_H / 2,
          Math.min.apply(null, zs), Math.max.apply(null, zs)],
        mesh: mesh, root: level, a0: a0, a1: a1, gone: false });
    }
  }

  function isCab(mesh) {
    var p = mesh.geometry && mesh.geometry.parameters;
    return !!(p && p.radiusTop === CAB_R && p.radiusBottom === CAB_R && p.height === CAB_H &&
      mesh.material && mesh.material.transparent);
  }

  function register(shell) {
    var frame = RC.models.airfieldStructure && RC.models.airfieldStructure.frame(shell.name);
    if (!frame || !shell.levels || !shell.levels[0]) return null;
    /* the record turns with the model inside the shell, so the damage bays
       and the panes agree with the walls that are actually there */
    shell.userData.structure = turned(shell.userData.structure, shell.userData.size);
    frame = turned(frame, shell.userData.size);
    return fit.register(shell, frame, 'airfieldPanes', FIELDS, function (level, into) {
      level.traverse(function (mesh) {
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        if (mesh.name === 'window-glass') fit.flatPanes(shell, level, mesh, frame, into);
        else if (isCab(mesh)) cabPanes(shell, level, mesh, frame, into);
      });
    });
  }

  /* the two shells this module registers panes on, and the hangar, whose
     own fittings — the room's strip lights and sliding door leaves — it
     hangs on their wall sections below */
  function owns(body) {
    return !!body && (body.name === 'control-tower' || body.name === 'airport-terminal' ||
      body.name === 'airportHangar');
  }

  /* wrap the factories: every shell built carries its panes */
  var airport = RC.models.airport;
  ['terminal', 'controlTower'].forEach(function (name) {
    if (!airport || typeof airport[name] !== 'function') return;
    var make = airport[name];
    airport[name] = function () {
      var shell = make.apply(this, arguments);
      if (shell) register(shell);
      return shell;
    };
  });

  /* the cab's sections as the windows building-damage.js reads for the
     tower, in the shell's frame between the mullions */
  var landmark = RC.models.landmarkDamage;
  if (landmark && typeof landmark.windows === 'function') {
    var windows = landmark.windows;
    landmark.windows = function (name) {
      if (name !== 'control-tower') return windows.apply(this, arguments);
      var out = [], step = Math.PI * 2 / SECTIONS, start = -Math.PI / 2;
      for (var k = 0; k < SECTIONS; k++) {
        var mid = start + (k + 0.5) * step, nx = Math.cos(mid), nz = Math.sin(mid);
        out.push({ x: nx * CAB_R, y: CAB_Y, z: nz * CAB_R, nx: nx, nz: nz,
          w: 2 * CAB_R * Math.sin(step / 2), h: CAB_H, clear: true });
      }
      return out;
    };
  }

  /* ---- the hangar's own fittings: the strip lights on its side walls and
     the sliding door leaves on its front. They are the room's, not the
     frame's — each hangs on the wall section it is fixed to, so a bay that
     comes down takes what it held with it, at once, and what still hangs on
     a standing section stays lit and solid. They are read where they are
     built — the leaves when the access is registered, the lights when the
     room is built — and kept, because a damaged room is shown as copies. ---- */
  var HW = 12.5, HD = 9, HH = 7, TALL = 5.5;   /* as airport-rooms.js builds them */
  var hangars = [], byHangar = new WeakMap();

  function fittingsOfHangar(body) {
    var rec = byHangar.get(body);
    if (!rec) {
      rec = { lights: [], leaves: [] };
      byHangar.set(body, rec);
      hangars.push(body);
    }
    return rec;
  }

  /* the object's box in the building's own frame, which is `frame`'s: the
     shell itself, or its room, built before it is put into the shell */
  function localBox(body, obj) {
    body.updateWorldMatrix(true, true);
    var box = new THREE.Box3().setFromObject(obj);
    var out = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    for (var i = 0; i < 8; i++) {
      var p = body.worldToLocal(new THREE.Vector3(
        i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
      out[0] = Math.min(out[0], p.x); out[1] = Math.max(out[1], p.x);
      out[2] = Math.min(out[2], p.y); out[3] = Math.max(out[3], p.y);
      out[4] = Math.min(out[4], p.z); out[5] = Math.max(out[5], p.z);
    }
    return out;
  }

  /* one fitting: every copy of it (a leaf stands on each level of detail),
     the mounting points of the wall section that holds it, where it hung */
  function addFitting(body, frame, obj, kind) {
    var rec = fittingsOfHangar(body), box = localBox(frame, obj);
    var cx = (box[0] + box[1]) / 2, cz = (box[4] + box[5]) / 2;
    var side = kind === 'leaf' ? obj.userData.side : (cx < 0 ? -1 : 1);
    var key = kind + side + ':' + cx.toFixed(1) + ',' + cz.toFixed(1);
    var list = kind === 'leaf' ? rec.leaves : rec.lights;
    var r = null;
    list.forEach(function (x) { if (x.key === key) r = x; });
    if (!r) {
      var points = [];
      if (kind === 'light') {
        /* fixed to the side wall along its whole length */
        var wx = side * (HW - 0.1);
        [box[2], (box[2] + box[3]) / 2, box[3]].forEach(function (y) {
          [box[4], cz, box[5]].forEach(function (z) { points.push({ x: wx, y: y, z: z }); });
        });
      } else {
        /* hung on the header track over the mouth, along its whole width */
        for (var i = 1; i <= 5; i++) {
          points.push({ x: box[0] + (box[1] - box[0]) * i / 6, y: (TALL + HH) / 2, z: HD });
        }
      }
      r = { key: key, kind: kind, side: side, points: points, objs: [], home: [],
        local: null, collider: obj.userData.collider || null,
        dropped: false, piece: null, saved: null };
      list.push(r);
    }
    /* a room built again brings new lamps in place of the old */
    if (kind === 'light') { r.objs = []; r.home = []; }
    if (r.objs.indexOf(obj) < 0) {
      frame.updateWorldMatrix(true, true);
      var pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      obj.matrixWorld.decompose(pos, q, s);
      var bq = frame.getWorldQuaternion(new THREE.Quaternion()).invert();
      /* as the building's own frame has it, for the fall; and as its parent
         has it, for putting it back */
      var local = { position: frame.worldToLocal(pos.clone()), quaternion: q.premultiply(bq), scale: s };
      r.objs.push(obj);
      r.home.push({ parent: obj.parent, position: obj.position.clone(),
        quaternion: obj.quaternion.clone(), scale: obj.scale.clone(), material: obj.material });
      if (!r.local) r.local = local;
      if (r.dropped) obj.parent.remove(obj);   /* it lies outside already */
    }
  }

  function readLeaves(body) {
    body.traverse(function (o) { if (o.name === 'hangar-door') addFitting(body, body, o, 'leaf'); });
  }

  function readLights(body, room) {
    var lamps = [];      /* first all found: addFitting may take one out */
    room.traverse(function (o) { if (o.name === 'strip-light' && o.isMesh) lamps.push(o); });
    lamps.forEach(function (o) { addFitting(body, room, o, 'light'); });
  }

  /* the access register is where the control hangs the leaves and sets the
     premises on the shell; the room, and its lights, are built later, when
     he comes near */
  var access = RC.buildingAccess;
  if (access && typeof access.register === 'function') {
    var registerAccess = access.register;
    access.register = function (model, shell) {
      var out = registerAccess.apply(this, arguments);
      if (shell && shell.name === 'airportHangar' && shell.userData.premises) {
        readLeaves(shell);
        var premises = shell.userData.premises;
        if (!premises.fitted && typeof premises.build === 'function') {
          premises.fitted = true;
          var build = premises.build;
          premises.build = function () {
            var room = build.apply(this, arguments);
            if (room) readLights(shell, room);
            return room;
          };
        }
      }
      return out;
    };
  }

  /* whether the section a fitting hangs on has failed, at one of its
     mounting points: cut away, its wall segment broken, or its bay down */
  function pointGone(body, f, cuts, p) {
    for (var i = 0; i < cuts.length; i++) {
      var b = cuts[i];
      if (p.x > b[0] - 0.05 && p.x < b[1] + 0.05 && p.y > b[2] - 0.05 && p.y < b[3] + 0.05 &&
          p.z > b[4] - 0.05 && p.z < b[5] + 0.05) return true;
    }
    if (!f) return false;
    var band = Math.floor((p.y - (f.body.userData.floorY || 0)) / f.storey);
    for (var j = 0; j < f.walls.length; j++) {
      var w = f.walls[j];
      if (w.level !== band || !w.broken) continue;
      if (w.side === 'x0' || w.side === 'x1') {
        if (Math.abs(p.x - w.ax) < 0.6 && p.z > Math.min(w.az, w.bz) - 0.01 && p.z < Math.max(w.az, w.bz) + 0.01) return true;
      } else if (Math.abs(p.z - w.az) < 0.6 && p.x > Math.min(w.ax, w.bx) - 0.01 && p.x < Math.max(w.ax, w.bx) + 0.01) return true;
    }
    for (var k = 0; k < f.bays.length; k++) {
      var bay = f.bays[k];
      if (p.x > bay.x0 - 0.01 && p.x < bay.x1 + 0.01 && p.z > bay.z0 - 0.01 && p.z < bay.z1 + 0.01) {
        return !!(bay.fallen || bay.top < f.storeys);
      }
    }
    return false;
  }

  /* a fitting whose section has failed comes down at once: off the building
     into the open, a solid thing that falls and lies where it lands */
  function letGo(body, r) {
    var obj = r.objs[0];
    var m = new THREE.Matrix4().compose(r.local.position, r.local.quaternion, r.local.scale);
    m.premultiply(body.matrixWorld);
    var pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(pos, q, s);
    r.objs.forEach(function (o) { if (o.parent) o.parent.remove(o); });
    obj.position.copy(pos); obj.quaternion.copy(q); obj.scale.copy(s);
    if (RC.core && RC.core.scene) RC.core.scene.add(obj);
    if (r.kind === 'light') {
      /* a detached light is out — its own material, so the lamps that still
         hang keep theirs */
      obj.material = obj.material.clone();
      obj.material.emissiveIntensity = 0;
    }
    if (r.collider && !r.collider.gone) {
      var c = r.collider;
      r.saved = { x0: c.x0, x1: c.x1, z0: c.z0, z1: c.z1, top: c.top };
      c.gone = true;
      c.x0 = c.x1 = (c.x0 + c.x1) / 2;
      c.z0 = c.z1 = (c.z0 + c.z1) / 2;
      c.top = 0;                    /* the walk goes through where it hung */
    }
    r.dropped = true;
    r.piece = obj;
    if (RC.structuralDebris) {
      var v = new THREE.Vector3(r.kind === 'light' ? r.side * 0.3 : 0, -0.4, r.kind === 'leaf' ? 0.4 : 0)
        .applyQuaternion(body.getWorldQuaternion(new THREE.Quaternion()));
      RC.structuralDebris.body(obj, { v: v, w: new THREE.Vector3(0.4, 0.2, 0.3),
        floor: function (x, z, y) {
          /* put back on repair: it rests where it is rather than falling again */
          if (!r.dropped) return y;
          return RC.car && RC.car.groundHeight ? RC.car.groundHeight(x, z) : 0;
        } });
    }
  }

  function dropWhere(body, gone) {
    var rec = byHangar.get(body);
    if (!rec) return;
    rec.lights.concat(rec.leaves).forEach(function (r) {
      if (r.dropped) return;
      var lost = 0;
      r.points.forEach(function (p) { if (gone(p)) lost++; });
      if (lost * 2 >= r.points.length) letGo(body, r);
    });
  }

  function dropUnsupported(body, f, cuts) {
    var all = f ? (f.cuts || []).concat(f.notches || [], f.exposed || []) : cuts || [];
    dropWhere(body, function (p) { return pointGone(body, f, all, p); });
  }

  /* building-damage.js calls these: giveWay when a blast breaks the walls,
     unseated when its cuts are worked through */
  function giveWay(f) {
    if (f && f.body && f.body.name === 'airportHangar') dropUnsupported(f.body, f, null);
  }

  function unseated(body, cuts) {
    if (body && body.name === 'airportHangar') dropUnsupported(body, null, cuts);
    return [];
  }

  /* when a wave of bays comes down, building-damage.js has the fractured
     wall collapse what stood on them: the fittings those bays held go with
     them, by the same bayDown it reads its own panes with */
  var fractured = RC.models.fracturedWall;
  if (fractured && typeof fractured.collapse === 'function') {
    var collapseWall = fractured.collapse;
    fractured.collapse = function (body, bayDown) {
      var out = collapseWall.apply(this, arguments);
      if (body && body.name === 'airportHangar' && typeof bayDown === 'function') {
        dropWhere(body, function (p) {
          var w = body.localToWorld(new THREE.Vector3(p.x, 0, p.z));
          return bayDown(body, w.x, w.z);
        });
      }
      return out;
    };
  }

  /* repair hangs them back as they were built, lit and solid */
  function restoreHangar(body) {
    var rec = byHangar.get(body);
    if (!rec) return;
    rec.lights.concat(rec.leaves).forEach(function (r) {
      if (!r.dropped) return;
      r.dropped = false;
      if (r.piece && r.piece.parent) r.piece.parent.remove(r.piece);
      r.objs.forEach(function (o, i) {
        var h = r.home[i];
        o.position.copy(h.position); o.quaternion.copy(h.quaternion); o.scale.copy(h.scale);
        if (o.material !== h.material) o.material = h.material;
        h.parent.add(o);
      });
      if (r.collider && r.saved) {
        var c = r.collider;
        c.x0 = r.saved.x0; c.x1 = r.saved.x1; c.z0 = r.saved.z0; c.z1 = r.saved.z1; c.top = r.saved.top;
        c.gone = false;
        r.saved = null;
      }
      r.piece = null;
    });
  }

  function clearFittings(body) {
    fit.clear(body);
    if (body) restoreHangar(body);
    else hangars.forEach(restoreHangar);
  }

  return { panes: fit.panes, struck: fit.struck, clear: clearFittings, owns: owns,
    bears: fit.bears, giveWay: giveWay, unseated: unseated, register: register,
    CAB: { r: CAB_R, h: CAB_H, y: CAB_Y, sections: SECTIONS } };
})();
