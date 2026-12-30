/* Real Car — the single version source. Bump this string in the same
 * pull request as every merge to main from now on, so a diagnostics
 * block always names the build it came from. */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window : global;
  var RC = root.RC = root.RC || {};
  RC.version = '0.1.19';
})();
