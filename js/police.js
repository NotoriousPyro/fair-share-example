/* Real Car — police: wanted level 0-3. The stars stay at 0 for now. */
window.RC = window.RC || {};
RC.police = (function () {
  'use strict';

  var state = { wanted: 0 };

  function init(scene) {
    /* no police cars yet */
  }

  function setWanted(n) {
    var v = Math.floor(n);
    if (isNaN(v)) v = 0;
    state.wanted = Math.max(0, Math.min(3, v));
  }

  function addStars(n) {
    setWanted(state.wanted + n);
  }

  function reset() {
    state.wanted = 0;
  }

  function update(dt) {
    /* pursuit comes later */
  }

  return {
    init: init,
    update: update,
    reset: reset,
    setWanted: setWanted,
    addStars: addStars,
    state: state
  };
})();
