/* Real Car — traffic routes data (data file, plan.md addendum 4).
 *
 * RC.data.routes = {
 *   spawns: [ { nodeId, vehicleType, area } ],
 *   densities: { city, country, highway },
 *   ambulanceRoute: [ nodeIds ]
 * }
 *
 * Pure data, classic script, self-registers on window.RC. No THREE, no DOM.
 * Units meters; north = -Z, east = +X (map-layout.md section 1). Graph:
 * RC.data.graph (js/data/map-graph.js); POIs: RC.data.pois (js/data/pois.js).
 * Read by the traffic and missions modules.
 *
 * spawns — where ambient vehicles enter the road graph, derived from the
 * map areas (map-layout.md v2):
 * - city: the four city exits to the country named in map section 3
 *   (Main St east C35, North St east C15, South St east C55, Central Ave
 *   south C53) — vehicles drive into the grid from the country.
 * - country: the interchange country sides (N4 north, N17 south, map
 *   section 5), the airport turnaround N24 (map sections 3/8) and the
 *   north end of the x=100 road N5 (edge C15-N5).
 * - highway: the map-edge ends H1/H5, where the "road closed" barriers
 *   and the traffic despawn sit (map section 1) — vehicles enter and
 *   leave there.
 * - emergency: the ambulance is based at the hospital driveway edge
 *   C33-C34 (node C34; mission-texts.md puts Dispatch at the hospital);
 *   the firetruck at the depot block frontage on 4th Ave (node C44; map
 *   section 7 depot/warehouse, block center (-150,-250), doors on
 *   x=-200). No fire-station POI exists in the canonical docs — move
 *   this spawn if the world places one.
 * vehicleType is one of the RC.models.vehicles types: sedan, van,
 * ambulance, firetruck. No cruiser spawns: police vehicles are spawned
 * by the police module, not by ambient traffic.
 * area matches the node's class in RC.data.graph (node.class carries the
 * area: city / country / highway / ramp).
 *
 * densities — target simultaneous ambient vehicles per area (counts),
 * starting points for the traffic module to tune: enough to feel alive
 * on city streets and the highway, fewer in the country.
 *
 * ambulanceRoute — the Ambulance Escort route (mission-texts.md:
 * hospital -> clinic, one way), transcribed verbatim from the pinned
 * sequence in map-layout.md v2 section 10. The map pins the route; it
 * is not a computed shortest path. Node ids in drive order. The POI
 * markers sit mid-edge, so the driven route is: start at the hospital
 * marker (-250,-308) on edge C33-C34, west on Main St — first node
 * C33; ... ; last node N2, then the final leg north on edge N2-N5 to
 * the clinic marker (96,-450), where the ambulance stops (success =
 * player AND ambulance inside the clinic marker). About 2.2 km, city
 * then country. All edges on this route are two-way; the one-way ramps
 * are not used.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.routes = {
  spawns: [
    { nodeId: 'C35', vehicleType: 'sedan', area: 'city' },
    { nodeId: 'C15', vehicleType: 'sedan', area: 'city' },
    { nodeId: 'C55', vehicleType: 'van', area: 'city' },
    { nodeId: 'C53', vehicleType: 'sedan', area: 'city' },
    { nodeId: 'N4', vehicleType: 'sedan', area: 'country' },
    { nodeId: 'N17', vehicleType: 'van', area: 'country' },
    { nodeId: 'N24', vehicleType: 'sedan', area: 'country' },
    { nodeId: 'N5', vehicleType: 'van', area: 'country' },
    { nodeId: 'H1', vehicleType: 'sedan', area: 'highway' },
    { nodeId: 'H5', vehicleType: 'van', area: 'highway' },
    { nodeId: 'C34', vehicleType: 'ambulance', area: 'city' },
    { nodeId: 'C44', vehicleType: 'firetruck', area: 'city' }
  ],
  densities: { city: 6, country: 2, highway: 4 },
  ambulanceRoute: ['C33', 'C32', 'C31', 'C41', 'C51', 'C52', 'C53', 'N9', 'N10', 'N20', 'N21', 'N22', 'N7', 'N6', 'N2']
};
