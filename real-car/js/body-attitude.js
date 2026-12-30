/* Visual suspension for the player's car. The chassis faces -Z, with
 * +X to the right. Only the exterior and wheel pivots move. */
window.RC = window.RC || {};
RC.bodyAttitude = (function () {
  'use strict';

  var heading = 0, forward = 0, lateral = 0;
  var pitch = 0, pitchVel = 0, roll = 0, pitchLoad = 0, rollLoad = 0;

  function update(dt, snap, state, latVel, body, wheels, roadPitch, roadRoll, rollDegrees) {
    if (snap) {
      pitch = pitchVel = roll = pitchLoad = rollLoad = 0;
    } else if (dt > 0) {
      /* Express the previous velocity in the current body axes before
         differencing. A sliding car can yaw without much lateral load. */
      var yaw = state.heading - heading;
      var c = Math.cos(yaw), s = Math.sin(yaw);
      var longitudinal = (state.speed - (forward * c - lateral * s)) / dt;
      var sideways = (latVel - (lateral * c + forward * s)) / dt;

      /* Positive pitch lifts the nose. Positive roll lifts the right
         side in a right turn. Limit suspension travel even on impact. */
      var targetPitch = Math.max(-0.055, Math.min(0.055, longitudinal * 0.0065));
      var targetRoll = Math.max(-1, Math.min(1, sideways / 10)) * rollDegrees * Math.PI / 180;

      /* Load smoothing feeds a damped pitch spring, whose small overshoot
         reads as suspension bounce. Roll keeps the two smooth stages. */
      var k = 1 - Math.exp(-16 * dt);
      pitchLoad += (targetPitch - pitchLoad) * k;
      rollLoad += (targetRoll - rollLoad) * k;
      pitchVel += ((pitchLoad - pitch) * 60 - pitchVel * 4.5) * dt;
      pitch = Math.max(-0.065, Math.min(0.065, pitch + pitchVel * dt));
      roll += (rollLoad - roll) * k;
    }
    heading = state.heading;
    forward = state.speed;
    lateral = latVel;

    body.rotation.set(roadPitch + pitch, 0, roadRoll + roll);
    /* applyTerrain has just set the wheel heights. Cancel only the
       additional suspension displacement, preserving each kerb sample. */
    for (var i = 0; i < wheels.length; i++) {
      var w = wheels[i];
      if (w.node) w.node.position.y += pitch * w.z - roll * w.x;
    }
  }

  return { update: update };
})();
