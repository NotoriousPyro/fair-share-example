/* Real Car — world: the road graph and its geometry. A simple oval for now. */
window.RC = window.RC || {};
RC.world = (function () {
  'use strict';

  var RX = 60;        // oval radius along x (m)
  var RZ = 40;        // oval radius along z (m)
  var HALF = 5;       // road half width (m)
  var N = 128;        // centerline samples around the oval
  var LANE = 2.2;     // right-lane offset from the centerline (m)

  var points = [];    // centerline samples (THREE.Vector3)
  var tangents = [];  // unit tangent per sample
  var rights = [];    // unit right vector per sample
  var graph = { nodes: [], edges: [] };
  var length = 0;
  var group = null;

  function build() {
    for (var i = 0; i < N; i++) {
      var a = (i / N) * Math.PI * 2;
      var p = new THREE.Vector3(Math.cos(a) * RX, 0, Math.sin(a) * RZ);
      var t = new THREE.Vector3(-Math.sin(a) * RX, 0, Math.cos(a) * RZ).normalize();
      var r = new THREE.Vector3(-t.z, 0, t.x);
      points.push(p);
      tangents.push(t);
      rights.push(r);
      graph.nodes.push({ id: i, pos: p.clone() });
    }
    for (var j = 0; j < N; j++) {
      var k = (j + 1) % N;
      var len = points[j].distanceTo(points[k]);
      graph.edges.push({ a: j, b: k, length: len });
      length += len;
    }
  }

  function init(scene) {
    if (!points.length) build();
    group = new THREE.Group();

    var ground = new THREE.Mesh(
      new THREE.PlaneGeometry(2000, 2000),
      new THREE.MeshLambertMaterial({ color: 0x4a7c3a })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    group.add(ground);

    var positions = [];
    var indices = [];
    for (var i = 0; i < N; i++) {
      var p = points[i];
      var r = rights[i];
      positions.push(p.x + r.x * HALF, 0.05, p.z + r.z * HALF);
      positions.push(p.x - r.x * HALF, 0.05, p.z - r.z * HALF);
    }
    for (var s = 0; s < N; s++) {
      var n = (s + 1) % N;
      var a0 = s * 2;
      var b0 = s * 2 + 1;
      var a1 = n * 2;
      var b1 = n * 2 + 1;
      indices.push(a0, b0, a1, b0, b1, a1);
    }
    var roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();
    var road = new THREE.Mesh(
      roadGeo,
      new THREE.MeshLambertMaterial({ color: 0x3a3a3e, side: THREE.DoubleSide })
    );
    road.receiveShadow = true;
    group.add(road);

    var dashGeo = new THREE.PlaneGeometry(0.18, 2.2);
    dashGeo.rotateX(-Math.PI / 2);
    var dashMat = new THREE.MeshBasicMaterial({ color: 0xd8d8d8, side: THREE.DoubleSide });
    for (var d = 0; d < N; d += 4) {
      var dash = new THREE.Mesh(dashGeo, dashMat);
      dash.rotation.y = Math.atan2(tangents[d].x, tangents[d].z);
      dash.position.set(points[d].x, 0.07, points[d].z);
      group.add(dash);
    }

    scene.add(group);
  }

  function pointAt(t) {
    var f = (((t % 1) + 1) % 1) * N;
    var i = Math.floor(f) % N;
    var frac = f - Math.floor(f);
    var j = (i + 1) % N;
    var pos = points[i].clone().lerp(points[j], frac);
    var tan = tangents[i].clone().lerp(tangents[j], frac).normalize();
    var right = new THREE.Vector3(-tan.z, 0, tan.x);
    return { pos: pos, tangent: tan, right: right };
  }

  function nearestRoad(pos) {
    var best = { dist: Infinity, point: null, index: 0, t: 0, tangent: null };
    for (var i = 0; i < N; i++) {
      var j = (i + 1) % N;
      var a = points[i];
      var b = points[j];
      var abx = b.x - a.x;
      var abz = b.z - a.z;
      var apx = pos.x - a.x;
      var apz = pos.z - a.z;
      var len2 = abx * abx + abz * abz;
      var t = len2 > 0 ? (apx * abx + apz * abz) / len2 : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      var px = a.x + abx * t;
      var pz = a.z + abz * t;
      var dx = pos.x - px;
      var dz = pos.z - pz;
      var dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < best.dist) {
        best.dist = dist;
        best.point = new THREE.Vector3(px, 0, pz);
        best.index = i;
        best.t = t;
        best.tangent = tangents[i];
      }
    }
    return best;
  }

  function startPose() {
    var p = points[0];
    var r = rights[0];
    return {
      pos: new THREE.Vector3(p.x + r.x * LANE, 0, p.z + r.z * LANE),
      heading: Math.atan2(tangents[0].x, tangents[0].z)
    };
  }

  function lightState(id) {
    return 'green';
  }

  return {
    init: init,
    pointAt: pointAt,
    nearestRoad: nearestRoad,
    startPose: startPose,
    lightState: lightState,
    graph: graph,
    points: points,
    halfWidth: HALF,
    laneOffset: LANE,
    sampleCount: N,
    get length() { return length; }
  };
})();
