/* Real Car — js/gpu-time.js: how long the graphics card takes to draw a
 * frame, where the browser can tell (EXT_disjoint_timer_query_webgl2). The
 * answer comes some frames later and nothing ever waits for it.
 *
 * RC.gpuTime = {
 *   measure(gl, draw),  calls draw() and times the card's work for it
 *   ms(),               the smoothed time, or null while nobody can tell
 *   clear()             after a restored context: start over
 * } */
window.RC = window.RC || {};
RC.gpuTime = (function () {
  'use strict';

  var SETTLE = 0.1;         /* how fast the time follows */
  var WAITING = 4;          /* answers on their way at most */

  var context = null, timer = null, pending = [], mean = null;

  function clear() {
    context = timer = mean = null;
    pending = [];
  }

  function collect(gl) {
    while (pending.length) {
      var query = pending[0];
      if (gl.isQuery(query)) {
        if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
        /* the card was interrupted: the number means nothing */
        if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
          var ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
          mean = mean === null ? ms : mean + (ms - mean) * SETTLE;
        }
        gl.deleteQuery(query);
      }
      pending.shift();
    }
  }

  function measure(gl, draw) {
    if (gl !== context) {
      clear();
      context = gl;
      timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    }
    if (timer) collect(gl);
    if (!timer || pending.length >= WAITING) return draw();
    var query = gl.createQuery();
    gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
    try {
      draw();
    } finally {
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      pending.push(query);
    }
  }

  return { measure: measure, ms: function () { return mean; }, clear: clear };
})();
