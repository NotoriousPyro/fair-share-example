/* Real Car — diagnostics block in the Settings panel: the version and a
 * Copy diagnostics button. The button gathers a plain-text report
 * (version, average fps and frame ms over ~2 s, draw calls, triangles,
 * GPU renderer string, weak-mode flag, viewport, protocol, user agent,
 * timestamp, car and camera pose) and copies it, so a report from any
 * machine names exactly what ran and where the player was. Own DOM, own
 * rAF only while a measurement runs, file:// safe: the clipboard falls
 * back to a selectable textarea. */
window.addEventListener('DOMContentLoaded', function () {
  'use strict';

  var RC = window.RC || {};
  var panel = document.getElementById('settings-panel');
  if (!panel) return;
  var back = document.getElementById('btn-settings-back');

  var block = document.createElement('div');
  block.id = 'diagnostics-block';

  var version = document.createElement('div');
  version.style.cssText = 'font:14px sans-serif;opacity:0.85;margin:2px 0 8px';
  version.textContent = 'Version ' + (RC.version || 'unknown');
  block.appendChild(version);

  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'big-btn secondary';
  button.id = 'btn-copy-diagnostics';
  button.textContent = 'Copy diagnostics';
  block.appendChild(button);

  var status = document.createElement('div');
  status.style.cssText = 'font:12px sans-serif;opacity:0.8;min-height:1em;margin:4px 0';
  block.appendChild(status);

  var out = document.createElement('textarea');
  out.readOnly = true;
  out.rows = 12;
  out.style.cssText = 'display:none;width:100%;box-sizing:border-box;font:11px monospace;margin-top:6px';
  block.appendChild(out);

  if (back && back.parentNode === panel) panel.insertBefore(block, back);
  else panel.appendChild(block);

  var measuring = false;

  function setStatus(text) { status.textContent = text; }

  function gpuName(renderer) {
    try {
      var gl = renderer.getContext();
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) :
        gl.getParameter(gl.RENDERER));
    } catch (e) {
      return 'unavailable';
    }
  }

  function poseLines() {
    var lines = [];
    var car = RC.car && RC.car.state;
    if (car && car.pos) {
      lines.push('car: x=' + car.pos.x.toFixed(1) + ' z=' + car.pos.z.toFixed(1) +
        ' heading=' + (car.heading || 0).toFixed(2));
    }
    var cam = RC.camera && RC.camera.camera;
    if (cam && cam.position) {
      lines.push('camera: x=' + cam.position.x.toFixed(1) +
        ' y=' + cam.position.y.toFixed(1) + ' z=' + cam.position.z.toFixed(1));
    }
    return lines;
  }

  function compose(fps, frameMs, seconds) {
    var renderer = RC.core && RC.core.renderer;
    var info = renderer && renderer.info && renderer.info.render;
    var lines = [
      'Real Car diagnostics',
      'version: ' + (RC.version || 'unknown'),
      'fps: ' + fps.toFixed(1) + ' avg, ' + frameMs.toFixed(1) + ' ms/frame over ' +
        seconds.toFixed(1) + ' s',
      'draw calls: ' + (info ? info.calls : 'n/a'),
      'triangles: ' + (info ? info.triangles : 'n/a'),
      'gpu: ' + (renderer ? gpuName(renderer) : 'n/a'),
      /* core.js init sets shadowMap.enabled = !weak, so the live
         renderer state is the weak-mode flag actually in effect */
      'weak mode: ' + (renderer ? (renderer.shadowMap.enabled ? 'no' : 'yes') : 'n/a'),
      'viewport: ' + window.innerWidth + 'x' + window.innerHeight +
        ' @' + (window.devicePixelRatio || 1),
      'protocol: ' + window.location.protocol,
      'user agent: ' + navigator.userAgent,
      'time: ' + new Date().toISOString()
    ];
    return lines.concat(poseLines()).join('\n');
  }

  function fallback(text) {
    out.value = text;
    out.style.display = 'block';
    out.focus();
    out.select();
    out.scrollTop = 0;
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    setStatus(ok ? 'Copied' : 'Select the text above and copy it');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        setStatus('Copied');
      }, function () {
        fallback(text);
      });
    } else {
      fallback(text);
    }
  }

  /* ~2 s of frame times on our own rAF, only while a measurement runs
     and the panel is still open; closing the panel cancels it. */
  function measure(done) {
    var started = false, start = 0, frames = 0;
    function step(now) {
      if (panel.style.display === 'none') {
        measuring = false;
        setStatus('');
        return;
      }
      if (!started) { started = true; start = now; frames = 0; }
      else frames++;
      var elapsed = now - start;
      if (elapsed >= 2000 && frames > 0) {
        measuring = false;
        done(frames * 1000 / elapsed, elapsed / frames, elapsed / 1000);
        return;
      }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  button.addEventListener('click', function () {
    if (RC.audio) { RC.audio.init(); RC.audio.click(); }
    if (measuring) return;
    measuring = true;
    out.style.display = 'none';
    setStatus('Measuring for 2 s...');
    measure(function (fps, frameMs, seconds) {
      var text = compose(fps, frameMs, seconds);
      setStatus('');
      copyText(text);
    });
  });
});
