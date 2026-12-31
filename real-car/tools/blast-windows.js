/* look real-car/index.html --js real-car/tools/blast-windows.js
 * A car exploding beside a painted house or shop front must break its bricks and a window.
 * Throws if not. Reload after use. */
(async () => {
  document.querySelector('#btn-new').click();
  await person('wait 12000');
  const skip = [...document.querySelectorAll('button,div')].find(e => e.textContent.trim() === 'Skip intro');
  if (skip) skip.click();
  await person('wait 1500');
  /* the first front with a window painted on it */
  let body, at;
  RC.core.scene.traverse(o => {
    if (body || !(o.name === 'house' || o.name === 'shop') || !o.userData.size) return;
    if (o.parent && o.parent.name === o.name) return;
    o.updateWorldMatrix(true, true);
    const face = o.localToWorld(new THREE.Vector3(0, 0, o.userData.size.z / 2));
    const out = new THREE.Vector3(0, 0, 1).transformDirection(o.matrixWorld);
    if (!RC.car.paintedWindow(o, face.x, face.z, out.x, out.z)) return;
    body = o;
    at = face.addScaledVector(out, 2);
  });
  const panes = () => RC.core.scene.children.filter(o => o.userData.hit).length;
  const before = panes();
  RC.blast.detonate({ x: at.x, z: at.z }, { kind: 'car' });
  await person('wait 6000');
  let gone = 0;
  RC.models.fracturedWall.pieces(body)?.forEach(p => { if (p.detached) gone++; });
  const windows = panes() - before;
  if (!gone || !windows) throw Error('bricks gone ' + gone + ', windows broken ' + windows);
  return 'bricks gone ' + gone + ', windows broken ' + windows;
})()
