'use strict';
require('./helpers/script-limit.js');
var assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
var root = path.join(__dirname, '..');
var context = { console: console };
context.window = context.self = context;
context.RC = { models: {} };
vm.createContext(context);
['js/vendor/three.min.js', 'js/models/hospital-rooms.js'].forEach(function (file) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
});
var models = context.RC.models.hospitalRooms;

/* a front, a back and a side room, as the hospital's storeys have them */
function room(x0, x1, z0, z1, x, z, nx, nz) {
  return { floor: 3, y: 12, x0: x0, x1: x1, z0: z0, z1: z1, door: { x: x, z: z, nx: nx, nz: nz } };
}
var rooms = [room(-30, -18, 19.2, 25, -24, 19.2, 0, 1), room(-6, 6, 19.2, 25, 0, 19.2, 0, 1),
  room(6, 18, -25, -19.2, 12, -19.2, 0, -1), room(22, 30, -6.4, 6.4, 22, 0, 1, 0)];
var made = models.build(3, rooms);
assert.strictEqual(made.position.y, 12);
assert.strictEqual(made.userData.rooms.length, rooms.length);
assert.strictEqual(made.userData.colliders.length,
  made.userData.rooms.reduce(function (n, r) { return n + r.colliders.length; }, 0));
made.userData.colliders.forEach(function (c) { assert(c.hx > 0 && c.hz > 0); });
made.userData.rooms.forEach(function (r, i) {
  var at = rooms[i], door = at.door;
  assert(r.colliders.length > 2, r.name + ' is furnished');
  r.colliders.forEach(function (b) {
    assert(b.x0 >= at.x0 && b.x1 <= at.x1 && b.z0 >= at.z0 && b.z1 <= at.z1, r.name + ': inside its walls');
    /* a metre into the room, straight from the door, as wide as the door */
    for (var d = 0; d <= 1; d += 0.1) {
      for (var s = -0.6; s <= 0.6; s += 0.1) {
        var x = door.x + door.nx * d - door.nz * s, z = door.z + door.nz * d + door.nx * s;
        assert(!(x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1), r.name + ': the door is clear');
      }
    }
  });
});
assert.strictEqual(made.userData.rooms[1].name, "NURSES' STATION");
assert(/^WARD 3\d\d$/.test(made.userData.rooms[0].name));
assert(models.build(0, rooms).children.length, 'signs in reception');
