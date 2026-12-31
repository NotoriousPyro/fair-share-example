/* Real Car — js/world/signals.js: the traffic lights of the world: their
 * 36 s cycle, the poles and heads, and the lamps that change. */
window.RC = window.RC || {};
RC.worldParts = RC.worldParts || {};
RC.worldParts.signals = function (W) {
  'use strict';

  var incident = W.incident, nodeWidth = W.nodeWidth, nowMs = W.nowMs,
    widthOf = W.widthOf;

  var CYCLE = 36;         /* traffic light period, seconds (sec.6) */
  var lights = [];        /* {node, axis, lamps, last} */
  var trafficLightBatch = null;
  var infoCache = {};
  var t0 = nowMs();

  /* ---------------- traffic lights (sec.6) ---------------- */

  function intersectionInfo(nodeId) {
    if (infoCache[nodeId]) return infoCache[nodeId];
    var list = incident[nodeId] || [];
    var nd = W.graph.nodes[nodeId];
    var ewArt = false, nsArt = false, firstAxis = null;
    for (var k = 0; k < list.length; k++) {
      var e = list[k];
      var a = W.graph.nodes[e.a], b = W.graph.nodes[e.b];
      var axis = Math.abs(b.x - a.x) >= Math.abs(b.z - a.z) ? 'ew' : 'ns';
      if (firstAxis === null) firstAxis = axis;
      if (e.class === 'arterial') {
        if (axis === 'ew') ewArt = true; else nsArt = true;
      }
    }
    var info = {
      primary: ewArt ? 'ew' : (nsArt ? 'ns' : (firstAxis || 'ew')),
      arterial: ewArt || nsArt,
      signalized: !!nd && nd.class === 'city' && list.length >= 2
    };
    infoCache[nodeId] = info;
    return info;
  }

  function dirAxis(d) {
    if (d === 'e' || d === 'w') return 'ew';
    if (d === 'n' || d === 's') return 'ns';
    return null;
  }

  function stateFor(nodeId, axis, atMs) {
    var info = intersectionInfo(nodeId);
    if (!info.signalized) return 'green';
    var nd = W.graph.nodes[nodeId];
    var phase = ((nd.x + nd.z) % CYCLE + CYCLE) % CYCLE;
    var seconds = (atMs === undefined ? nowMs() - t0 : atMs) / 1000;
    var t = (((seconds - phase) % CYCLE) + CYCLE) % CYCLE;
    var primary = axis === info.primary;
    if (info.arterial) {
      if (primary) return t < 18 ? 'green' : (t < 21 ? 'yellow' : 'red');
      return t < 21 ? 'red' : (t < 33 ? 'green' : 'yellow');
    }
    if (primary) return t < 15 ? 'green' : (t < 18 ? 'yellow' : 'red');
    return t < 18 ? 'red' : (t < 33 ? 'green' : 'yellow');
  }

  function lightState(id, dir, atMs) {
    if (!W.graph) return 'green';
    var nodeId = id, d = dir;
    if (typeof id === 'string' && id.indexOf(':') >= 0) {
      var parts = id.split(':');
      nodeId = parts[0];
      if (!d) d = parts[1];
    }
    if (!W.graph.nodes[nodeId]) return 'red';
    var axis = dirAxis(d);
    if (!axis) return 'red';
    return stateFor(nodeId, axis, atMs);
  }

  function dirLetter(dx, dz) {
    if (Math.abs(dx) >= Math.abs(dz)) return dx > 0 ? 'e' : 'w';
    return dz > 0 ? 's' : 'n';
  }

  function buildTrafficLights() {
    if (!RC.models || !RC.models.street || !RC.models.street.trafficLight) return;
    var nodes = W.graph.nodes;
    var records = [];
    for (var id in nodes) {
      if (nodes[id].class !== 'city') continue;
      var list = incident[id] || [];
      for (var k = 0; k < list.length; k++) {
        var e = list[k];
        var other = W.graph.nodes[e.a === id ? e.b : e.a];
        var nd = nodes[id];
        var ddx = nd.x - other.x, ddz = nd.z - other.z;
        var dl = Math.sqrt(ddx * ddx + ddz * ddz) || 1;
        var ux = ddx / dl, uz = ddz / dl;       /* travel direction */
        var rx = -uz, rz = ux;                  /* right of travel */
        var crossHalf = (nodeWidth[id] || 12) / 2;
        var appHalf = widthOf(e.class) / 2;
        /* Lateral offset of the pole center. City sidewalks are 3 m, so
           appHalf + 1.5 already stands on them; country approaches have
           only a 1 m gravel shoulder beside the surface, so the offset
           is clamped to keep the pole center on that shoulder — the
           heads stay on every approach. */
        var lateral = appHalf + 1.5;
        if (e.class === 'country') lateral = Math.min(lateral, appHalf + 0.5);
        var head = RC.models.street.trafficLight();
        /* pole on the right sidewalk ~2 m before the crossing edge;
           the arm (local +X) reaches left over the approach lanes and
           the lamp face (local -Z) looks at the oncoming traffic */
        head.position.set(
          nd.x - ux * (crossHalf + 2) + rx * lateral,
          0,
          nd.z - uz * (crossHalf + 2) + rz * lateral
        );
        head.rotation.y = Math.atan2(ux, uz);
        head.updateMatrixWorld(true);
        var light = null;
        if (head.userData && head.userData.lamps) {
          light = {
            node: id,
            axis: dirAxis(dirLetter(ux, uz)),
            lamps: head.userData.lamps,
            last: null
          };
          lights.push(light);
        }
        var record = {
          head: head, light: light,
          x: head.position.x, z: head.position.z,
          staticMesh: head.children[0], lampMeshes: {}
        };
        head.children.forEach(function (mesh) {
          ['red', 'yellow', 'green'].forEach(function (color) {
            if (head.userData.lamps && mesh.material === head.userData.lamps[color]) {
              record.lampMeshes[color] = mesh;
            }
          });
        });
        records.push(record);
      }
    }
    trafficLightBatch = makeTrafficLightBatch(records);
    if (trafficLightBatch) W.root.add(trafficLightBatch.group);
    updateLamps();
  }

  /* One static draw plus on/off draws per lens color. Factory heads stay
     detached as matrix and state records; visible instances are packed
     per part so distance and frustum culling keep their old behavior. */
  function makeTrafficLightBatch(records) {
    if (!records.length) return null;
    var first = records[0];
    var group = new THREE.Group();
    group.name = 'trafficLight-batches';
    var all = [];
    function add(name, template, material) {
      var mesh = new THREE.InstancedMesh(template.geometry, material, records.length);
      mesh.name = name;
      mesh.castShadow = template.castShadow;
      mesh.receiveShadow = template.receiveShadow;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.visible = false;
      /* the instances change with the view: a sphere kept from the first
         shot would let later shots fly through the poles */
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
      mesh.userData.next = 0;
      group.add(mesh);
      all.push(mesh);
      return mesh;
    }
    var staticBatch = add('trafficLight-static', first.staticMesh, first.staticMesh.material);
    var lamps = {};
    ['red', 'yellow', 'green'].forEach(function (color) {
      var template = first.lampMeshes[color];
      if (!template) return;
      var on = template.material.clone(), off = template.material.clone();
      on.emissiveIntensity = 1;
      off.emissiveIntensity = 0;
      lamps[color] = {
        on: add('trafficLight-' + color + '-on', template, on),
        off: add('trafficLight-' + color + '-off', template, off)
      };
    });
    return {
      group: group, records: records, static: staticBatch, lamps: lamps, all: all,
      colors: ['red', 'yellow', 'green'],
      frustum: new THREE.Frustum(), projection: new THREE.Matrix4(),
      worldMatrix: new THREE.Matrix4(), sphere: new THREE.Sphere()
    };
  }

  function trafficPartVisible(batch, mesh, matrix) {
    var geometry = mesh.geometry;
    if (!geometry.boundingSphere) geometry.computeBoundingSphere();
    batch.worldMatrix.multiplyMatrices(batch.group.matrixWorld, matrix);
    batch.sphere.copy(geometry.boundingSphere).applyMatrix4(batch.worldMatrix);
    return batch.frustum.intersectsSphere(batch.sphere);
  }

  function pushTrafficInstance(mesh, matrix) {
    var index = mesh.userData.next;
    mesh.setMatrixAt(index, matrix);
    mesh.userData.next = index + 1;
  }

  function updateTrafficLightBatches(camera) {
    var batch = trafficLightBatch;
    if (!batch || !camera) return;
    /* Off lenses stay dark at every hour (emissive 0 since the batch
       build): unlit glass reads as dark, and any glow would read as a
       second lit colour next to the live lamp. */
    batch.group.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    batch.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    batch.frustum.setFromProjectionMatrix(batch.projection);
    for (var i = 0; i < batch.all.length; i++) batch.all[i].userData.next = 0;
    var far = W.scene && W.scene.fog ? W.scene.fog.far : 0;
    for (var r = 0; r < batch.records.length; r++) {
      var record = batch.records[r];
      var dx = record.x - camera.position.x, dz = record.z - camera.position.z;
      /* a pole just out of view still throws its shadow into it */
      var near = dx * dx + dz * dz < 60 * 60;
      if (typeof far === 'number' && far > 0) {
        var limit = far + 20;
        if (dx * dx + dz * dz >= limit * limit) continue;
      }
      if (near || trafficPartVisible(batch, batch.static, record.staticMesh.matrixWorld)) {
        pushTrafficInstance(batch.static, record.staticMesh.matrixWorld);
      }
      for (var c = 0; c < 3; c++) {
        var color = batch.colors[c];
        var mesh = record.lampMeshes[color], pair = batch.lamps[color];
        if (!mesh || !pair) continue;
        var state = record.light && record.light.last;
        if (!state && record.light) state = stateFor(record.light.node, record.light.axis);
        var target = state === color ? pair.on : pair.off;
        if (trafficPartVisible(batch, target, mesh.matrixWorld)) {
          pushTrafficInstance(target, mesh.matrixWorld);
        }
      }
    }
    for (var b = 0; b < batch.all.length; b++) {
      var mesh = batch.all[b];
      mesh.count = mesh.userData.next;
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  function updateLamps() {
    for (var i = 0; i < lights.length; i++) {
      var L = lights[i];
      var st = stateFor(L.node, L.axis);
      if (st === L.last) continue;
      L.last = st;
      var lamps = L.lamps;
      if (lamps.red) lamps.red.emissiveIntensity = st === 'red' ? 1 : 0.05;
      if (lamps.yellow) lamps.yellow.emissiveIntensity = st === 'yellow' ? 1 : 0.05;
      if (lamps.green) lamps.green.emissiveIntensity = st === 'green' ? 1 : 0.05;
    }
  }

  return {
    updateLamps: updateLamps,
    buildTrafficLights: buildTrafficLights,
    updateTrafficLightBatches: updateTrafficLightBatches,
    lightState: lightState
  };
};
