/* look real-car/index.html --js real-car/tools/stinger-deploy.js
 * A three-star flight up a road with room for a tyre strip only 140 m ahead
 * must still get one. Throws if not. Reload after use. */
(() => {
  const x = -500, z = -300, block = { seen: null };
  const chase = {
    wanted: 3, driving: true, speed: 23, pos: { x: x, z: z + 140 },
    place: (want, least) => least > 140 ? null :
      { x: x, z: z, fx: 0, fz: -1, cls: 'street', ang: 0 },
    block: mesh => (block.seen = { mesh: mesh }),
    unblock: b => b.mesh.removeFromParent(),
    unseen: () => true
  };
  RC.stingers.reset(chase);
  for (let t = 0; t < 8 && !RC.stingers.deployment; t += 0.1) RC.stingers.update(0.1, chase);
  const laid = !!RC.stingers.deployment;
  RC.stingers.reset(chase);
  if (!laid) throw Error('No strip on a short road');
  return 'strip laid on a short road';
})()
