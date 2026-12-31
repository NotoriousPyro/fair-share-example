/* Graphics preferences are ceilings in Auto and exact choices in Manual.
   Only preferences persist. A slow scene never overwrites the user's choices. */
window.RC = window.RC || {};
RC.graphicsQuality = (function () {
  'use strict';

  var key = 'real-car-graphics-v1', budget = 1000 / 45;
  var names = ['shadows', 'mirrors', 'reflections', 'spill', 'particles', 'scenery'];
  var values = ['off', 'low', 'high'];
  // Scale, then maximum detail in the order above. Trim extra passes first.
  var steps = [
    [1,    2, 2, 2, 2, 2, 2],
    [1,    1, 1, 1, 2, 2, 2],
    [0.9,  0, 1, 1, 1, 2, 2],
    [0.8,  0, 1, 0, 1, 1, 1],
    [0.7,  0, 0, 0, 0, 1, 1],
    [0.6,  0, 0, 0, 0, 0, 0],
    [0.5,  0, 0, 0, 0, 0, 0]
  ];
  var listeners = [], level = 0, startLevel = 0, preset = null;
  var settings = defaults(), effective, fps = null;
  var last = null, elapsed = 0, frames = 0, slow = 0, fast = 0, recovery = 8, probing = false;

  function defaults() {
    return { mode: 'auto', scale: 1, shadows: 'high', mirrors: 'high',
      reflections: 'high', spill: 'high', particles: 'high', scenery: 'high' };
  }

  function merge(patch) {
    if (!patch) return;
    if (patch.mode === 'manual' || patch.mode === 'auto') settings.mode = patch.mode;
    if (Number.isFinite(patch.scale)) settings.scale = Math.max(0.5, Math.min(1, patch.scale));
    names.forEach(function (name) {
      if (values.indexOf(patch[name]) >= 0) settings[name] = patch[name];
    });
  }

  function apply() {
    var row = steps[settings.mode === 'manual' ? 0 : level];
    effective = { mode: settings.mode, scale: Math.min(settings.scale, row[0]) };
    names.forEach(function (name, i) {
      effective[name] = values[Math.min(values.indexOf(settings[name]), row[i + 1])];
    });
    listeners.forEach(function (fn) { fn(effective); });
  }

  function clear() {
    last = null;
    elapsed = frames = slow = fast = 0;
  }

  function init(initial, override) {
    startLevel = level = initial;
    settings = defaults();
    try { merge(JSON.parse(window.localStorage.getItem(key))); } catch (e) {}
    // Legacy diagnostic links are temporary and never write to storage.
    preset = override;
    if (preset) {
      settings = defaults();
      settings.mode = 'manual';
      if (preset === 'low') {
        settings.scale = 0.5;
        names.forEach(function (name) { settings[name] = 'off'; });
      }
    }
    clear();
    apply();
  }

  function set(patch) {
    preset = null;
    merge(patch);
    try { window.localStorage.setItem(key, JSON.stringify(settings)); } catch (e) {}
    clear();
    apply();
  }

  function reset() {
    level = startLevel;
    recovery = 8;
    probing = false;
    set(defaults());
  }

  function sample(now, active) {
    if (!active) { clear(); return; }
    var dt = now - last;
    if (last === null || dt <= 0 || dt > 500) {
      clear();
      last = now;
      return;
    }
    last = now;
    elapsed += dt;
    frames++;
    if (elapsed < 1000) return;
    var ms = elapsed / frames;
    fps = 1000 / ms;
    elapsed = frames = 0;
    if (settings.mode !== 'auto') return;
    slow = ms > budget ? slow + 1 : 0;
    fast = ms < 18.5 ? fast + 1 : 0;
    if (slow >= 2 && level < steps.length - 1) {
      level++;
      // A failed recovery probe should not keep repeating in the same scene.
      if (probing) recovery = Math.min(32, recovery * 2);
      probing = false;
    } else if (fast >= recovery && level > 0) {
      level--;
      if (probing) recovery = 8;
      probing = true;
    } else return;
    clear();
    apply();
  }

  return {
    init: init, sample: sample, set: set, reset: reset,
    onChange: function (fn) {
      listeners.push(fn);
      if (effective) fn(effective);
    },
    get settings() { return settings; },
    get effective() { return effective; },
    get fps() { return fps; },
    get preset() { return preset; },
    get atFloor() { return settings.mode === 'auto' && level === steps.length - 1; }
  };
})();
