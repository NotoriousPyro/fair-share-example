/* Door plaque for buildings.home. Add houseMarker() to the front-door
 * hinge at its local origin. The panel faces +Z and swings with the leaf. */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.houseMarker = (function () {
  'use strict';

  var plaque;

  function build() {
    var canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 192;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#b59a61';
    ctx.fillRect(0, 0, 512, 192);
    ctx.fillStyle = '#095441';
    ctx.fillRect(8, 8, 496, 176);
    ctx.strokeStyle = ctx.fillStyle = '#fff8de';
    ctx.lineWidth = 11;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    /* Arrow through an open doorway. */
    ctx.beginPath();
    ctx.moveTo(80, 57);
    ctx.lineTo(80, 36);
    ctx.lineTo(147, 36);
    ctx.lineTo(147, 156);
    ctx.lineTo(80, 156);
    ctx.lineTo(80, 135);
    ctx.moveTo(32, 96);
    ctx.lineTo(112, 96);
    ctx.moveTo(89, 73);
    ctx.lineTo(112, 96);
    ctx.lineTo(89, 119);
    ctx.stroke();
    ctx.font = 'bold 88px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('ENTER', 177, 100, 299);

    var face = new THREE.CanvasTexture(canvas);
    face.colorSpace = THREE.SRGBColorSpace;
    face.anisotropy = 4;
    var geometry = new THREE.BoxGeometry(0.64, 0.24, 0.024);
    /* Sample brass at the outer edge on the sides and back. */
    var uv = geometry.attributes.uv;
    var normal = geometry.attributes.normal;
    for (var i = 0; i < uv.count; i++) {
      if (normal.getZ(i) !== 1) uv.setXY(i, 0.006, 0.5);
    }
    geometry.clearGroups();
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: face }));
  }

  return function houseMarker() {
    if (!plaque) plaque = build();
    var marker = plaque.clone();
    marker.name = 'house-marker';
    marker.position.set(0.48, 1.42, 0.044);
    marker.userData.size = { x: 0.64, z: 0.024, height: 0.24 };
    return marker;
  };
})();
