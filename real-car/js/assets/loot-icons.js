/* Original inventory artwork. Each loot model name supplies an embedded
 * image src for the HUD and a lazily shared sRGB texture for WebGL. */
window.RC = window.RC || {};
RC.lootIcons = (function () {
  'use strict';

  function icon(art) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 48 48" ' +
      'stroke-linejoin="round" stroke-linecap="round">' + art + '</svg>';
    var src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    var map;
    return {
      src: src,
      texture: function () {
        if (!map) {
          map = new THREE.TextureLoader().load(src);
          map.colorSpace = THREE.SRGBColorSpace;
        }
        return map;
      }
    };
  }

  var pendant =
    '<path fill="#70e2ff" stroke="#fff2bf" stroke-width="2" d="M15 28l5-6h8l5 6-9 11z"/>' +
    '<path fill="#247bb6" d="M16 28h16l-8 9z"/>' +
    '<path fill="#fff" d="M16 28l5-5h4l-3 5z"/>' +
    '<path fill="#92efff" d="M22 28h5l-3 9z"/>';
  var screen =
    '<rect x="6" y="10" width="36" height="22" rx="1" fill="#276690"/>' +
    '<path fill="#62bde3" d="M6 10h23L9 32H6z"/>' +
    '<path fill="#b8edff" d="M6 10h9l-9 10z"/>' +
    '<path fill="#164066" d="M42 17v15H28z"/>';

  return {
    jewellery: icon(
      '<rect x="6" y="5" width="36" height="31" rx="5" fill="#86243b" stroke="#ffa6a1" stroke-width="2"/>' +
      '<rect x="10" y="9" width="28" height="23" rx="3" fill="#470e29"/>' +
      '<path d="M13 12Q24 33 35 12" fill="none" stroke="#fff3cb" stroke-width="3" stroke-dasharray="1 4"/>' +
      '<path fill="#bb364b" stroke="#ffce76" stroke-width="2" d="M7 30h34l3 6v6H4v-6z"/>' +
      '<path fill="#6f192a" d="M5 36h38v5H5z"/><path fill="#ffe194" d="M20 35h8v6h-8z"/>' +
      '<g transform="translate(0 -3)">' + pendant + '</g>'),

    cash: icon(
      '<g transform="rotate(-14 24 24)">' +
      '<rect x="5" y="17" width="38" height="21" rx="2" fill="#93b88e" stroke="#dceccb" stroke-width="2"/>' +
      '<path stroke="#376449" stroke-width="2" d="M6 34h36"/>' +
      '<rect x="5" y="10" width="38" height="21" rx="2" fill="#36734d" stroke="#dcf3bf" stroke-width="2"/>' +
      '<path fill="#98d395" d="M12 13h24q0 4 4 4v7q-4 0-4 4H12q0-4-4-4v-7q4 0 4-4"/>' +
      '<circle cx="26" cy="20.5" r="6" fill="#34704b"/><circle cx="36" cy="20" r="2" fill="#34704b"/>' +
      '<path fill="#ffe0a1" d="M13 9h7v30h-7z"/><path fill="#ed9931" d="M15 9h3v30h-3z"/></g>'),

    tv: icon(
      '<path d="M13 33l-5 6m27-6 5 6" stroke="#c5d6e2" stroke-width="4"/>' +
      '<g transform="translate(-1 3) scale(1.042 .88)"><rect x="3" y="7" width="42" height="28" rx="2" fill="#101a25" stroke="#c5d6e2" stroke-width="2"/>' +
      screen + '<circle cx="40" cy="34" r="1.2" fill="#80ffac"/></g>'),

    electronics: icon(
      '<path fill="#e1eaf2" d="M5 12h10l4-6h12l4 6h8v8H5z"/>' +
      '<rect x="3" y="14" width="42" height="26" rx="4" fill="#354658" stroke="#c9d9e4" stroke-width="2"/>' +
      '<path d="M8 16v21" stroke="#17212b" stroke-width="5"/>' +
      '<circle cx="26" cy="26" r="13" fill="#101824" stroke="#e1eaf2" stroke-width="2"/>' +
      '<circle cx="26" cy="26" r="9" fill="#25638a" stroke="#ff714e" stroke-width="2"/>' +
      '<circle cx="27" cy="27" r="5" fill="#15283f"/><circle cx="23" cy="22" r="3" fill="#c0faff"/>'),

    laptop: icon(
      '<rect x="6" y="6" width="36" height="26" rx="2" fill="#172637" stroke="#deeaf1" stroke-width="2"/>' +
      '<g transform="translate(4 0) scale(.833 .9)">' + screen + '</g>' +
      '<path fill="#c1ccd8" stroke="#e8f4ff" stroke-width="2" d="M6 32h36l4 9H2z"/>' +
      '<path fill="#384854" d="M9 33h30l2 4H7zM20 38h8v2h-8z"/>'),

    wristwatch: icon(
      '<rect x="17" y="2" width="14" height="44" rx="3" fill="#bc7730" stroke="#ffd378" stroke-width="2"/>' +
      '<circle cx="24" cy="24" r="14" fill="#25334b" stroke="#ffdb85" stroke-width="4"/>' +
      '<path d="M24 15v9l7 4" stroke="#fff5d8" stroke-width="3" fill="none"/>' +
      '<circle cx="24" cy="24" r="2" fill="#ffbf51"/>'),

    necklace: icon(
      '<path d="M7 6Q8 21 24 25Q40 21 41 6" stroke="#ffd26a" stroke-width="4" fill="none"/>' +
      '<path d="M7 6Q8 21 24 25Q40 21 41 6" stroke="#fff6cb" stroke-dasharray="1 5" stroke-width="3" fill="none"/>' +
      '<g transform="translate(-6 -3) scale(1.25)">' + pendant + '</g>')
  };
})();
