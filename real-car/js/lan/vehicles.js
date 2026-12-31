/* Host-side seat ownership. A vehicle ID comes from the host's spawn
 * registry. A player ID comes from the session, never the request body. */
window.RC = window.RC || {};
RC.lanVehicleSeats = function () {
  'use strict';

  var vehicles = new Map();
  var riders = new Map();

  function register(id, mesh, count) {
    if (vehicles.has(id) || !Number.isInteger(count) || count < 1) return false;
    vehicles.set(id, { mesh: mesh, seats: new Array(count).fill(null) });
    return true;
  }

  function claim(player, id, seat, position) {
    var vehicle = vehicles.get(id);
    if (!vehicle || riders.has(player) || !Number.isInteger(seat) ||
        seat < 0 || seat >= vehicle.seats.length || vehicle.seats[seat] !== null ||
        !position) return false;

    var at = vehicle.mesh.position;
    if (!(Math.hypot(position.x - at.x, position.y - at.y, position.z - at.z) <= 4)) return false;
    vehicle.seats[seat] = player;
    riders.set(player, { id: id, seat: seat });
    return true;
  }

  function release(player) {
    var rider = riders.get(player);
    if (!rider) return null;
    vehicles.get(rider.id).seats[rider.seat] = null;
    riders.delete(player);
    return rider;
  }

  function remove(id) {
    var vehicle = vehicles.get(id);
    if (!vehicle) return [];
    var occupants = vehicle.seats.filter(function (player) { return player !== null; });
    occupants.forEach(release);
    vehicles.delete(id);
    return occupants;
  }

  return {
    register: register,
    claim: claim,
    release: release,
    remove: remove,
    seat: function (player) { return riders.get(player) || null; },
    driver: function (id) {
      var vehicle = vehicles.get(id);
      return vehicle ? vehicle.seats[0] : null;
    }
  };
};
