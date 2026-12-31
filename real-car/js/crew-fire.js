/* gangs.js chooses the hostile and turns the walker. Step after the weapon
 * pose, passing null while disengaged so a new encounter starts with aim. */
window.RC = window.RC || {};
RC.crewFire = (function () {
  'use strict';

  var timers = new WeakMap();

  function update(dt, figure, weapon, hostile, aim) {
    var t = timers.get(figure);
    if (!t) {
      t = { target: null, aimed: 0, wait: 0, second: false };
      timers.set(figure, t);
    }
    t.wait = Math.max(0, t.wait - dt);
    if (!weapon || !weapon.ready || !aim || figure.userData.shotDown ||
        hostile === figure || (hostile && hostile !== RC.player &&
        (!hostile.visible || hostile.userData.shotDown))) hostile = null;
    if (t.target !== hostile) {
      t.target = hostile;
      t.aimed = 0;
    }
    if (!hostile) return false;
    t.aimed += dt;
    if (t.aimed < 0.3 || t.wait > 0) return false;

    var muzzle = weapon.muzzle.getWorldPosition(new THREE.Vector3());
    if (!RC.weapons.crewShot(muzzle, aim, figure, hostile)) {
      // Reacquire after an interruption without tracing every frame.
      t.aimed = 0;
      return false;
    }
    weapon.fire();
    t.wait = t.second ? 1.5 : 0.34;
    t.second = !t.second;
    return true;
  }

  return { update: update };
})();
