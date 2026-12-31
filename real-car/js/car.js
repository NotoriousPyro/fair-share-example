/* Real Car — car: the player sedan (RC.models.sedan) and its driving
 * physics, tuned by RC.data.tuning.car and RC.data.physicsTuning.
 *
 * Interface (plan.md): RC.car = { init(scene), reset(pos, heading),
 * update(dt, input), state, mesh, maxSpeed } plus setCockpitView(bool)
 * used by the camera module. state = { pos: THREE.Vector3, heading,
 * speed (m/s, negative = reversing), rpm, gear (1..5) } plus steer and
 * throttle echoes of the last input. input = { steer (-1..1, +1 = right),
 * throttle (0/1), brake (0/1) } as RC.core.input.state() produces.
 *
 * HEADING CONVENTION (consumers must match): state.heading is the car
 * root's rotation.y. The models face -Z at rotation 0, so the forward
 * vector is (-sin h, -cos h) and heading 0 faces north (-Z) — the same
 * convention as RC.data.pois start.headingVector { x: 0, z: -1 }.
 * world.startPose() must return headings in this convention.
 *
 * Physics (engine and gearbox defaults mirror js/data/tuning.js):
 * - Full throttle follows accelCurve (knots [speedMps, accelMps2],
 *   linear interpolation); speed is capped at maxSpeed. 0-50 km/h in
 *   about 6 s per the curve.
 * - Service brakes build pressure and share tyre grip with steering.
 *   Holding brake at rest selects reverse. Coasting adds rolling and
 *   aerodynamic resistance.
 * - Road-wheel angle follows the rack rate and speed curve. Bicycle
 *   geometry gives the requested yaw, limited by axle loads and grip.
 * - Automatic 5-speed gearbox: upshift at each gear's upAt (m/s),
 *   downshift 2 m/s below the lower gear's upAt (hysteresis).
 *   rpm = 700 + |v| * ratio * 140, clamped to 700..6500 (redline),
 *   exposed in state for the HUD and the engine audio; wheelspin
 *   adds its slip speed so flooring it from rest revs the engine.
 * - Body attitude (js/body-attitude.js): roll up to bodyRoll degrees
 *   (4) towards the outside of a turn, and a damped pitch spring
 *   driven by longitudinal load — the nose dives under braking and
 *   lifts under hard acceleration with a small overshoot that reads
 *   as suspension bounce. Applied to the exterior model only.
 * - Soft ground limits full gas to about 40 km/h. Resistance builds
 *   gradually in reverse so the car can back out of a field.
 * - Lateral slip + handbrake (the canon skid trigger):
 *   the velocity vector lags the heading — grip damps the lateral part
 *   quickly in normal driving; the handbrake (Shift) lets the rear
 *   slide on constant tyre friction (no lateral cap while sliding — a
 *   cap would swallow the speed as the car turns and stop it on the
 *   spot) and adds decel, GTA-style. Full throttle with big steering
 *   in the mid speed band eases the rear grip for a power slide, and
 *   throttle alone keeps a started slide alive while the driver
 *   countersteers. state.slip = max(|lateral m/s| / max(|speed|, 2),
 *   drive slip) capped at 1.5; state.wheelSlip is the drive slip
 *   alone; state.handbrake mirrors the key; state.groundSpeed = speed
 *   over the ground, slide included (forward speed alone collapses
 *   once the car is sideways). audio.js skidStateFromGame() reads
 *   slip, groundSpeed and handbrake every engine() call, so the canon
 *   skid loop sounds on its own once physics supplies them.
 * - Wheelspin: full throttle from rest or on loose ground spins the
 *   driven (front) wheels above road speed — state.wheelSlip, faster
 *   wheel rotation, a rev flare and a little lost drive — fading out
 *   with speed so normal driving is unaffected.
 * - Tyre marks and smoke: while the player's own sedan is visibly
 *   driven on paved ground, sliding wheels leave recycled ribbon
 *   marks and a fixed pool of smoke puffs through RC.models.skid
 *   (front wheels under wheelspin, rear wheels under a handbrake or
 *   power slide); grass takes neither. The module's shared maps are
 *   painted at init and never disposed.
 * - Crash damage visuals: a reported impact at 3 m/s or more leaves a
 *   dent decal on the player's car and on a rammed traffic car, at
 *   4 m/s a masonry mark on a building wall, and at 7 m/s the wheel
 *   nearest the contact hides and a shared-geometry clone tumbles to
 *   rest. The player's own sedan also gives way where it was hit: at
 *   5 m/s a door, the hood, the trunk lid or the bumper comes loose, at
 *   7 m/s or when hit again it falls off (models/sedan-parts.js).
 *   Artwork (decals dentTexture/impactTexture, vehicles
 *   crashPart) is built once at init — part models merged to one mesh
 *   per material, clones sharing geometry and materials — and capped
 *   (6 dents, 10 wall marks, 8 falling parts); round resets clear
 *   everything and restore wheels and panels. Light bumps leave no mark.
 * - Horn (H): edge-polled from the raw key map (core.js input.state()
 *   only produces steer/throttle/brake) and forwarded to
 *   RC.audio.horn(down); the synth enforces the canon min/max press.
 * - Impacts: static obstacles (building, barn, silo, tree and fence
 *   footprints via userData.size under the world root, parked cars,
 *   plus the road-closed barriers) are collected once (a tree is solid at its trunk only,
 *   the car pushes through the leaves); moving traffic
 *   footprints are rebuilt each frame from RC.traffic.vehicles. Two
 *   collision circles along the heading test them each frame, push the
 *   car out, remove the into-obstacle velocity component (slide along)
 *   and report RC.audio.crash with an intensity from the impact speed.
 *   The frame move is split into substeps of at most SUBSTEP_MAX_DIST
 *   (under CAR_RADIUS) so a fast frame cannot carry a circle past a
 *   thin footprint between samples.
 *   A rammed traffic car reacts too: a hit from behind pushes it
 *   forward so it rolls on, a head-on hit costs it speed, and the
 *   sideways shove eases over 0.2 s with a little turn instead of
 *   jumping in one frame; its own driving then re-accelerates it and
 *   eases it back into the lane.
 * - Ride height: the car rides at the height of the ground below it. A
 *   ray straight down under each wheel, tested against the raised
 *   pavement meshes (userData.kind 'sidewalk' from RC.roads.build —
 *   kerb strips and corner arcs) and the backdrop hill ridges (LOD
 *   groups named 'hill-ridge'), samples the ground under all four
 *   wheels. The body takes the plane through the samples — mean
 *   height, roll from the left/right averages, pitch from the
 *   front/back averages — and each wheel keeps its own residual
 *   offset from that plane, so no wheel ever floats or sinks: two
 *   wheels on the kerb lean the body, all four on it ride level at
 *   kerb top. The approach is smoothed so the climb reads as
 *   suspension travel, and the contact shadow stays flat on the
 *   ground. Road ribbons, junction patches, gravel shoulders and grass
 *   sit within 2.5 cm of y=0 and keep the old height; trees, buildings
 *   and fences are not ground and stay unsampled.
 *
 * Visuals: the exterior is RC.models.sedan() (wheels spin with speed
 * and the front wheels steer, via their userData). The cockpit
 * interior (RC.models.cockpit dashboard/wheel/seat/frame, pre-positioned
 * around the driver eye at tuning camera.cockpitEye) is a child of the
 * same root, hidden in chase view; setCockpitView(true) swaps them and
 * the steering wheel follows the input. userData.size is deliberately
 * not read here (shape pin: {x, z, height}; the model file converts
 * separately) — all dimensions come from tuning and the models'
 * own userData.
 *
 * Classic script, self-registers on window.RC, touches THREE only
 * inside function bodies. No external assets.
 */
window.RC = window.RC || {};
RC.car = (function () {
  'use strict';

  var DEFAULTS = {
    maxSpeed: 50,
    accelCurve: [
      [0, 2.75], [5, 2.47], [10, 2.19], [13.89, 1.9],
      [20, 1.52], [30, 1.05], [40, 0.9], [50, 0.5]
    ],
    brakeDecel: 8.5,
    steerLowSpeed: 1.8,
    steerHighSpeed: 0.55,
    gears: [
      { upAt: 5.6, ratio: 3.2 },
      { upAt: 11.1, ratio: 2.0 },
      { upAt: 18.1, ratio: 1.4 },
      { upAt: 26.4, ratio: 1.0 },
      { upAt: 50, ratio: 0.78 }
    ],
    bodyRoll: 4
  };

  var REVERSE_ACCEL_FACTOR = 0.4;   /* of curve(0) */
  var MAX_REVERSE = 6;              /* m/s */
  var ROLL_RESIST = 0.4;            /* m/s^2 coasting */
  var DRAG_QUAD = 0.0009;           /* coasting quadratic drag */
  var OFFROAD_DRAG_BASE = 0.8;     /* m/s^2 soft-ground drag at rest */
  var OFFROAD_DRAG_SLOPE = 0.12;   /* extra m/s^2 per m/s on soft ground */
  var IDLE_RPM = 700;
  var REDLINE_RPM = 6500;
  var physics = RC.data.physicsTuning;
  var DEG = Math.PI / 180;
  var HANDBRAKE_YAW = 1.1;          /* rear slides outward under lock */
  var HANDBRAKE_STOP = 0.40;        /* share of rear friction used to slow */
  var LAUNCH_SLIP_MAX = 0.75;      /* dry launch feel alone leaves no rubber */
  var LAUNCH_SLIP_SPEED = 7;        /* m/s over which launch slip fades */
  var LOOSE_SLIP_SPEED = 20;        /* m/s over which loose-surface slip fades */
  var SLIP_REF_SPEED = 6;           /* road-speed equivalent of full drive slip */
  var POWER_YAW_GAIN = 1.1;         /* extra yaw for a deliberate power slide */
  var GRIP_LATERAL = 9;             /* 1/s lateral damping, normal grip */
  var SLIDE_END = 1;                /* m/s of slide below which normal grip takes over */
  var SLIP_V_FLOOR = 2;             /* m/s denominator floor for the slip ratio */
  var SLIP_MAX = 1.5;               /* cap on the reported slip ratio */
  var CAR_RADIUS = 1.05;            /* collision circle radius, m */
  var CAR_AXLE = 1.25;              /* circle offset from center along heading, m */
  var BODY_HALF_W = 1.0;            /* outline of the car against porch posts, m */
  var BODY_HALF_L = 2.25;
  var SUBSTEP_MAX_DIST = 0.6;       /* m, longest single movement step in update:
                                       under CAR_RADIUS, so no step can carry a
                                       collision circle past a footprint between
                                       samples (through a fence, out its far side) */
  var CRASH_MIN_IMPACT = 1.2;       /* m/s into the wall before a sound */
  var CRASH_REPORT_GAP = 0.3;       /* s between crash reports in one contact */
  var CRASH_FULL_IMPACT = 14;       /* m/s into the wall mapping to intensity 1 */
  var HEALTH_MAX = 100;             /* health points every car starts with */
  var BURN_TIME = 6;                /* s a zero-health car burns before it explodes */
  var BLAST_RADIUS = 8;             /* m, explosion area damage reaches this far */
  var BLAST_DAMAGE = HEALTH_MAX;    /* damage at the centre, falling linearly to zero */
  var COLLISION_DAMAGE_PER_MS = 1.5; /* health points per m/s of impact above CRASH_MIN_IMPACT */
  var COLLISION_DAMAGE_MAX = 20;    /* cap on one reported impact's health damage */
  var TREE_TRUNK_HALF = 0.4;        /* m, solid half width of a tree: the trunk, not the crown */
  var POLE_HALF = 0.25;             /* m, solid half width of a lamppost or traffic light: the base, not the arm */
  var TRAFFIC_REACH = 8;            /* m, broad-phase before a traffic footprint is built */
  var RAM_SPEED_LOSS = 0.4;         /* m/s of speed a rammed car loses per m/s of impact */
  var RAM_SPEED_MIN = 0.5;          /* m/s, smallest visible dip */
  var RAM_SPEED_MAX = 6;            /* m/s, cap on one dip */
  var RAM_SWERVE_PER_IMPACT = 0.08; /* m of sideways shove per m/s of impact */
  var RAM_SWERVE_MIN = 0.15;        /* m, smallest visible shove */
  var RAM_SWERVE_MAX = 0.7;         /* m, cap on one shove */
  var RAM_PUSH_PER_IMPACT = 0.5;    /* m/s of forward push a rear hit gives per m/s of impact */
  var RAM_PUSH_MIN = 1.5;           /* m/s, smallest visible roll-on */
  var RAM_PUSH_MAX = 14;            /* m/s, cap on one push */
  var RAM_PLAYER_CARRY = 0.5;       /* share of closing speed the player keeps in a car-to-car hit */
  var SIDE_TURN_MAX = 0.22;         /* rad, player deflection at a crossing */
  var SIDE_HOLD_SPEED = 4;          /* m/s, below it a shoved car keeps its new place */
  var SIDE_TURN_RATE = 0.9;         /* rad/s, the deflection eases in, not one frame */
  var sideTurn = 0;                 /* rad of deflection still to turn */
  var POLICE_HIT_TURN = 0.35;       /* rad the nose swings on a takedown's first touch */
  var POLICE_HIT_SPEED_LOSS = 0.15; /* share of speed a takedown hit takes */
  var POLICE_HIT_SOUND = 0.5;       /* crash intensity of the takedown hit */
  var RAM_FOLLOW_DIST = 5;          /* m, centre distance traffic.js keeps to the car ahead */
  var RAM_BRAKE = 10;               /* m/s^2, the decel traffic.js brakes by (its BRAKE) */
  var KNOCK_TIME = 0.2;             /* s the sideways knock eases over, not one frame */
  var SIDE_TIME = 2 * KNOCK_TIME;    /* s for a side shove to coast to rest */
  var KNOCK_YAW_PER_M = 0.25;       /* rad of little turn per m of knock */
  var KNOCK_YAW_MAX = 0.12;         /* rad, cap on the turn (~7 deg) */
  var KNOCK_YAW_OUT = 0.4;          /* rad/s the turn eases back out after the knock */
  /* Active ram knocks, eased here over KNOCK_TIME so the shove never
     jumps in one frame. Entries write only public vehicle fields;
     traffic.js owns the swerve recovery and reads v.knockYaw for the
     little turn (placeVehicle adds it to the heading). */
  var knocks = [];
  var GROUND_LERP = 10;             /* 1/s ride-height smoothing toward the ground below */
  var WHEEL_TRACK = 0.75;           /* half track, m: fallback ground-sample offset */

  var tuning = DEFAULTS;
  var root = null;
  var bodyTilt = null;
  var lightsRig = null;         /* the beams' own rig, under the scene */
  var exterior = null;
  var sedanSize = null;
  var interior = null;
  var wheelSpin = null;
  var exteriorWheel = null;
  var wheels = [];
  var updateLights = null;
  var tailLamp = null, tailBase = 1;
  var gaugeUpdate = null;       /* cockpit dashboard userData.updateGauges */
  var cockpit = false;
  var wheelAngle = 0;           /* road wheel, degrees right */
  var pressure = 0;             /* service brake, 0..1 */
  var latVel = 0;               /* lateral slide velocity, m/s, + = right */
  var driveSlip = 0;            /* driven-wheel speed above road speed, ratio */
  var sliding = false;          /* handbrake slide not caught yet */
  var hornDown = false;
  var obstacles = null;         /* static footprints, built lazily */
  var signalPosts = null;       /* the instanced traffic lights, see signalPostHit */
  /* Movable solid props registered by other modules (the mission
     ambulance): tested per frame from their mesh's live pose, the same
     way the player's standing cars are. */
  var dynamicStatics = [];
  function addDynamicStatic(mesh) {
    if (!mesh) return;
    for (var i = 0; i < dynamicStatics.length; i++) {
      if (dynamicStatics[i].mesh === mesh) return;
    }
    dynamicStatics.push({ mesh: mesh });
  }
  function removeDynamicStatic(mesh) {
    for (var i = dynamicStatics.length - 1; i >= 0; i--) {
      if (dynamicStatics[i].mesh === mesh) dynamicStatics.splice(i, 1);
    }
  }
  var KERB_CELL = 16;           /* metres per sidewalk lookup cell */
  var kerbGrid = null, ridgeGrid = null;
  var kerbRamps = [], rampHits = [];
  var groundRidge = false;      /* last groundHeight winner came from a hill ridge */
  var groundGrass = false;      /* last frame's wheels stood on soft grass */
  var groundRay = null, groundHit = null;
  var terrainRoll = 0, terrainPitch = 0;   /* smoothed body lean, rad */
  var contactShadow = null;     /* the model's blob, kept flat on the ground */
  var shadowOnHill = false;     /* shadow lies on the slope when the ground is ridge */
  var wheelRest = [];           /* per wheel: local x/z, rest y, radius, node */
  var wheelH = [];              /* ground height under each wheel */
  var wheelRidge = [];          /* per wheel: the winning ground was a hill ridge */
  var shadowQ = null, shadowQParent = null, shadowQWant = null, shadowE = null;
  var lastCrashReport = -1;
  var lastOdoPos = null;        /* previous frame pos, for the odometer */
  var powerDrift = 0;           /* throttle-held rear slide, 0..1 */
  /* Tyre marks and wheelspin smoke (RC.models.skid when loaded). Marks
     are recycled ribbon pieces in a fixed ring; smoke is a fixed puff
     pool. Both share the module's painted maps — never dispose a map. */
  var skidScene = null, skidApi = null, skidNight = null;
  var puffPool = [], puffNext = 0, puffWait = 0, warmMark = null;
  var markPool = [], markNext = 0;
  var markPts = [[], [], [], []], markLen = [0, 0, 0, 0];
  var PUFF_COUNT = 64, PUFF_LIFE = 0.9, PUFF_OPACITY = 0.5;
  var MARK_COUNT = 48, MARK_WIDTH = 0.24;
  /* Crash damage visuals, wired from the models' artwork (decals
     dentTexture, wall-impact.js, vehicles crashPart). Everything is
     built once at init and shared: decal meshes reuse one plane
     geometry and a few materials, part clones share merged geometry
     and the model's own materials, so a loose wheel costs one draw
     call per material instead of twenty. */
  var dentMats = [], impactMats = [], decalGeo = null, partModels = null;
  var WHEEL_DENT_RADIUS = 1.1;   /* m around a missing wheel */
  var dents = [], wallMarks = [], parts = [], lostPivots = [];
  var DENT_IMPACT = 3, MARK_IMPACT = 4, DETACH_IMPACT = 7;   /* m/s into the obstacle */
  var DENT_MAX = 6, MARK_MAX = 10, PART_MAX = 8;
  /* Wall marks, m: wide and half as high, the bigger one where it fits;
     lower edge above the plinth, about where the bumper hits; how far
     from the contact a mark may be. */
  var MARK_SIZES = [1, 0.7], MARK_LOWS = [0.4, 0.3, 0.5], MARK_REACH = 1.2;
  var PART_GRAVITY = 9.8, WHEELS_LOST_MAX = 2;
  /* The own sedan's doors, hood, trunk lid and bumper (sedan-parts.js).
     A hit loosens the panel on its side of the car, a harder one tears it
     off. open: how a loose one hangs, about its hinge; lie: the turn about
     Z that puts it on the ground with the painted side up. */
  var LOOSEN_IMPACT = 5;        /* m/s into the obstacle */
  var PANELS = {
    bumper: { axis: 'z', open: 0.13, lie: 0 },
    hood: { axis: 'x', open: 0.32, lie: 0 },
    trunk: { axis: 'x', open: -0.6, lie: 0 },
    doorLeft: { axis: 'y', open: -0.6, lie: -Math.PI / 2 },
    doorRight: { axis: 'y', open: 0.6, lie: Math.PI / 2 }
  };
  var PANELS_AT = { front: ['bumper', 'hood'], rear: ['trunk'],
    left: ['doorLeft'], right: ['doorRight'] };
  var panels = null;            /* name -> { pivot, center, half, hangs } */
  var swingT = 0;
  var WHEEL_LIE = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);

  var state = {
    pos: null,
    heading: 0,
    speed: 0,
    groundSpeed: 0,
    rpm: IDLE_RPM,
    odometer: 0,         /* meters driven this session, pos-delta sum */
    gear: 1,
    steer: 0,
    throttle: 0,
    slip: 0,
    wheelSlip: 0,
    handbrake: false,
    contact: false
  };

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  /* Raw key poll for controls core.js input.state() does not produce
     (handbrake, horn) — same seam the HUD action buttons use. */
  function keyDown(name) {
    var map = RC.data && RC.data.inputMap && RC.data.inputMap.keys;
    var codes = map && map[name];
    var keys = RC.core && RC.core.input && RC.core.input.keys;
    if (!codes || !keys) return false;
    for (var i = 0; i < codes.length; i++) if (keys[codes[i]]) return true;
    return false;
  }

  /* Static obstacle footprints, collected once from the world subtree
     (moving traffic is added to the scene directly and stays out; it is
     tested per frame in resolveImpacts). Included: buildings (named
     factories in models/buildings.js), the farm buildings, trees and
     fences (models/nature.js — all carry userData.size), parked cars
     (any vehicle carries userData.wheels), the road-closed barriers,
     the backdrop hill ridges (from their world bounds) and the batched
     lampposts (from the pole records the batch keeps). Traffic lights
     are tested per frame instead (signalPostHit). Excluded on
     purpose: the backdrop treeline, the pond (water, not solid) and the
     remaining street furniture — those stay drive-through as before. */
  var BUILDING_NAMES = {
    hospital: 1, shop: 1, blueHouse: 1, station: 1,
    airportHangar: 1, clinic: 1, house: 1, home: 1, 'cash-and-carry': 1
  };
  var NATURE_NAMES = {
    barn: 1, silo: 1, fence: 1, rail_stop: 1,
    tree_round: 1, tree_conifer: 1, tree_fruit: 1
  };

  /* What stands on the porch of a home, in front of the wall, as boxes in
     the frame of the house: [middle x, from the front wall, half x, half z].
     The bungalow: a post, a railing and a post on each side of the steps. */
  var PORCHES = {
    bungalow: [[-3.6, 1.65, 1.87, 0.37], [3.6, 1.65, 1.87, 0.37]]
  };

  function buildObstacles() {
    var scene = root && root.parent;
    var world = scene && scene.getObjectByName ? scene.getObjectByName('world') : null;
    if (!world) return;                       /* world not built yet: retry */
    obstacles = [];
    scene.updateMatrixWorld(true);
    var wp = new THREE.Vector3();
    var wq = new THREE.Quaternion();
    var we = new THREE.Euler();
    world.traverse(function (o) {
      var hx = 0, hz = 0;
      if (o.userData && Array.isArray(o.userData.poles)) {
        /* Lamps and signs can share a mesh. Each pole record gives
           the world coordinates of one solid base. */
        for (var pi = 0; pi < o.userData.poles.length; pi++) {
          var pole = o.userData.poles[pi];
          if (!pole || !Number.isFinite(pole.x) || !Number.isFinite(pole.z)) continue;
          obstacles.push({
            x: pole.x, z: pole.z, cos: 1, sin: 0,
            hx: POLE_HALF, hz: POLE_HALF,
            bound: Math.sqrt(2 * POLE_HALF * POLE_HALF) + CAR_AXLE + CAR_RADIUS + 1,
            obj: o
          });
        }
      }
      if (o.name === 'trafficLight-static') {
        signalPosts = o;
        return;
      }
      if (o.name === 'hill-ridge' && o.userData.hillCorner) {
        /* A bent ridge: five boxes along its 25 m bend, because one box
           around it would also stop the car on the open grass inside.
           The straight ridges beside it cover its two ends. */
        for (var bi = 0; bi < 5; bi++) {
          var turn = o.rotation.y + (bi + 0.5) * Math.PI / 10;
          obstacles.push({
            x: o.position.x + 25 * Math.sin(turn), z: o.position.z + 25 * Math.cos(turn),
            cos: Math.cos(turn), sin: Math.sin(turn), hx: 4, hz: 13.25,
            bound: Math.hypot(4, 13.25) + CAR_AXLE + CAR_RADIUS + 1,
            obj: o
          });
        }
        return;
      }
      if (o.name === 'hill-ridge') {
        /* Hill segments stand at rotations 0 or PI/2 (world.js
           buildHillRing), so the world AABB is the exact oriented
           footprint; register it axis-aligned. Every band shares one
           crest, so the union box is the ridge itself. */
        var box = new THREE.Box3().setFromObject(o);
        var bhx = (box.max.x - box.min.x) / 2, bhz = (box.max.z - box.min.z) / 2;
        if (!(bhx > 0) || !(bhz > 0)) return;
        obstacles.push({
          x: (box.min.x + box.max.x) / 2, z: (box.min.z + box.max.z) / 2,
          cos: 1, sin: 0, hx: bhx, hz: bhz,
          bound: Math.sqrt(bhx * bhx + bhz * bhz) + CAR_AXLE + CAR_RADIUS + 1,
          obj: o
        });
        return;
      }
      if (o.name === 'road-closed-barrier') {
        hx = 7.7; hz = 0.35;
      } else if ((BUILDING_NAMES[o.name] || NATURE_NAMES[o.name]) &&
                 o.userData && o.userData.size) {
        hx = o.userData.size.x / 2;
        hz = o.userData.size.z / 2;
        /* a car pushes through leaves and stops at the trunk */
        if (o.name.indexOf('tree_') === 0) hx = hz = TREE_TRUNK_HALF;
      } else if (o.userData && o.userData.wheels !== undefined && o.userData.size) {
        hx = o.userData.size.x / 2;
        hz = o.userData.size.z / 2;
      } else {
        return;
      }
      if (!(hx > 0) || !(hz > 0)) return;
      o.getWorldPosition(wp);
      o.getWorldQuaternion(wq);
      we.setFromQuaternion(wq, 'YXZ');
      var rot = we.y;
      function solid(x, z, hx, hz, obj) {
        obstacles.push({
          x: x, z: z,
          cos: Math.cos(rot), sin: Math.sin(rot),
          hx: hx, hz: hz,
          bound: Math.sqrt(hx * hx + hz * hz) + CAR_AXLE + CAR_RADIUS + 1,
          obj: obj,
          porch: !obj
        });
      }
      solid(wp.x, wp.z, hx, hz, o);
      if (o.name === 'home' && PORCHES[o.userData.kind]) {
        PORCHES[o.userData.kind].forEach(function (b) {
          var at = o.localToWorld(new THREE.Vector3(b[0], 0, o.userData.plan.front.z + b[1]));
          /* no obj: a hit here leaves no mark on the wall behind */
          solid(at.x, at.z, b[2], b[3], null);
        });
      }
    });
  }

  /* Raised ground meshes collected once from the world subtree: kerb
     strips and corner arcs (RC.roads.build tags them userData.kind
     'sidewalk'), porches, steps and platforms of the buildings and the
     backdrop hill ridges (LOD groups named 'hill-ridge'). Every other driveable surface (road ribbons,
     junction patches, gravel shoulders, grass) sits within 2.5 cm of
     y=0, so only these change the height the car rides at. */
  var STEP_MAX = 0.35;          /* m: flat building parts up to here are ground */

  /* The building this mesh belongs to, or null. Of a building with bands
     only the near one counts, whichever the camera shows. */
  function buildingOf(o, world) {
    for (var part = o, p = o.parent; p && p !== world; part = p, p = p.parent) {
      if (BUILDING_NAMES[p.name] || p.userData.floorY !== undefined) {
        if (!p.isLOD) {
          if (p.parent && p.parent.isLOD) continue;
          return p;
        }
        return part === p.levels[0].object ? p : null;
      }
    }
    return null;
  }

  function buildKerbGrid() {
    var scene = root && root.parent;
    var world = scene && scene.getObjectByName ? scene.getObjectByName('world') : null;
    if (!world) return;                       /* world not built yet: retry */
    kerbGrid = {};
    ridgeGrid = {};
    /* The ray starts above the tallest ridge crest (12 m) and reaches
       past y=0, so a wheel under a hill slope still finds its surface. */
    groundRay = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 24);
    groundHit = new THREE.Vector3();
    scene.updateMatrixWorld(true);
    world.traverse(function (o) {
      if (!o.isMesh) return;
      var grid = kerbGrid;
      var building = o.userData.kind !== 'sidewalk' && buildingOf(o, world);
      if (o.userData.kind !== 'sidewalk' && !building) {
        /* Hill ridges: skip the LOD bands the camera is not showing
           (every band carries the same geometry). They index into their
           own grid so the shadow can tell hill ground from road/kerb. */
        var ridge = false;
        for (var p = o.parent; p && p !== world; p = p.parent) {
          if (p.visible === false) return;
          if (p.name === 'hill-ridge') { ridge = true; break; }
        }
        if (!ridge) return;
        grid = ridgeGrid;
      }
      /* The park ramps are separate, rotated meshes. Keep their local
         ray tests so rounding at the slope edges stays identical. */
      if (o.userData.subkind === 'curbRamp') {
        kerbRamps.push(o);
        return;
      }
      var pos = o.geometry.attributes.position, index = o.geometry.index;
      var vertices = [];
      for (var i = 0; i < pos.count; i++) {
        vertices.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
      }
      /* The render batch spans the city. Index just the upward faces
         a downward ray can hit, including the rounded kerb corners. */
      var count = index ? index.count : pos.count;
      for (var j = 0; j < count; j += 3) {
        var a = vertices[index ? index.getX(j) : j];
        var b = vertices[index ? index.getX(j + 1) : j + 1];
        var c = vertices[index ? index.getX(j + 2) : j + 2];
        if ((b.z - a.z) * (c.x - a.x) <= (b.x - a.x) * (c.z - a.z)) continue;
        if (building && (Math.max(a.y, b.y, c.y) > STEP_MAX ||
            Math.max(a.y, b.y, c.y) - Math.min(a.y, b.y, c.y) > 0.01)) continue;
        var minX = Math.floor(Math.min(a.x, b.x, c.x) / KERB_CELL);
        var maxX = Math.floor(Math.max(a.x, b.x, c.x) / KERB_CELL);
        var minZ = Math.floor(Math.min(a.z, b.z, c.z) / KERB_CELL);
        var maxZ = Math.floor(Math.max(a.z, b.z, c.z) / KERB_CELL);
        for (var x = minX; x <= maxX; x++) {
          var column = grid[x] || (grid[x] = {});
          for (var z = minZ; z <= maxZ; z++) {
            if (!column[z]) column[z] = [];
            column[z].push(a, b, c);
          }
        }
      }
    });
  }

  /* Same downward triangle test as the mesh raycast. Keep the highest
     hit where strips overlap, without allocating a hit list per wheel. */
  function groundHeight(x, z) {
    if (!kerbGrid) buildKerbGrid();
    if (!kerbGrid) return 0;
    groundRay.ray.origin.set(x, 20, z);
    rampHits.length = 0;
    groundRay.intersectObjects(kerbRamps, false, rampHits);
    var height = rampHits.length ? rampHits[0].point.y : 0;
    groundRidge = false;
    var column = kerbGrid[Math.floor(x / KERB_CELL)];
    var faces = column && column[Math.floor(z / KERB_CELL)];
    if (faces) {
      for (var i = 0; i < faces.length; i += 3) {
        if (groundRay.ray.intersectTriangle(faces[i], faces[i + 1], faces[i + 2], true, groundHit)) {
          height = Math.max(height, groundHit.y);
        }
      }
    }
    /* hill ridges live in their own grid so the shadow can tell them
       from road and kerb (which keep the flat shadow) */
    var rcolumn = ridgeGrid && ridgeGrid[Math.floor(x / KERB_CELL)];
    var rfaces = rcolumn && rcolumn[Math.floor(z / KERB_CELL)];
    if (rfaces) {
      for (var k = 0; k < rfaces.length; k += 3) {
        if (groundRay.ray.intersectTriangle(rfaces[k], rfaces[k + 1], rfaces[k + 2], true, groundHit)) {
          if (groundHit.y > height) { height = groundHit.y; groundRidge = true; }
        }
      }
    }
    return height;
  }

  /* Per-wheel rest data in car-local space (x right, z back), captured
     once at init: the ground is sampled under each wheel and the body
     leans on the plane through the samples. Falls back to four fixed
     offsets when the model exposes no wheel pivots (body lean only). */
  function captureWheelRest() {
    wheelRest = [];
    if (!exterior) return;
    exterior.updateMatrixWorld(true);
    var wp = new THREE.Vector3();
    for (var i = 0; i < wheels.length; i++) {
      wheels[i].getWorldPosition(wp);
      var lp = exterior.worldToLocal(wp.clone());
      wheelRest.push({
        x: lp.x, z: lp.z, node: wheels[i],
        restY: wheels[i].position.y,
        r: wheels[i].userData.radius || 0.33
      });
    }
    if (!wheelRest.length) {
      var pts = [[-WHEEL_TRACK, -CAR_AXLE], [WHEEL_TRACK, -CAR_AXLE],
                 [-WHEEL_TRACK, CAR_AXLE], [WHEEL_TRACK, CAR_AXLE]];
      for (var k = 0; k < pts.length; k++) {
        wheelRest.push({ x: pts[k][0], z: pts[k][1], node: null, restY: 0, r: 0 });
      }
    }
    contactShadow = exterior.getObjectByName('contact-shadow') || null;
    wheelH = wheelRest.map(function () { return 0; });
    wheelRidge = wheelRest.map(function () { return false; });
  }

  /* Ground height under each wheel at the current pose. Car-local
     (x right, z back) maps to world through the heading: right is
     (cos h, -sin h), back is (sin h, cos h). */
  function sampleGround() {
    var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
    for (var i = 0; i < wheelRest.length; i++) {
      var w = wheelRest[i];
      wheelH[i] = groundHeight(
        state.pos.x + w.x * cosH + w.z * sinH,
        state.pos.z - w.x * sinH + w.z * cosH);
      wheelRidge[i] = groundRidge;
    }
  }

  /* Ride at the ground below: the body takes the plane through the
     wheel samples — mean height, roll from the left/right averages,
     pitch from the front/back averages — smoothed so a kerb climb
     reads as suspension travel. Each wheel then keeps the residual
     between its own ground height and that plane as a local offset,
     so no wheel ever floats or sinks, even mid-climb or with one
     wheel on the kerb. The contact shadow stays flat on the ground
     at the plane height. snap=true jumps straight to the targets. */
  function applyTerrain(dt, snap) {
    if (!wheelRest.length) return;
    sampleGround();
    var sum = 0, hL = 0, hR = 0, hF = 0, hB = 0;
    var nL = 0, nR = 0, nF = 0, nB = 0;
    var minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (var i = 0; i < wheelRest.length; i++) {
      var w = wheelRest[i], h = wheelH[i];
      sum += h;
      if (w.x < 0) { hL += h; nL++; } else { hR += h; nR++; }
      if (w.z < 0) { hF += h; nF++; } else { hB += h; nB++; }
      if (w.x < minX) minX = w.x;
      if (w.x > maxX) maxX = w.x;
      if (w.z < minZ) minZ = w.z;
      if (w.z > maxZ) maxZ = w.z;
    }
    var targetY = sum / wheelRest.length;
    var targetRoll = Math.atan2(hR / (nR || 1) - hL / (nL || 1), maxX - minX || 1);
    var targetPitch = Math.atan2(hF / (nF || 1) - hB / (nB || 1), maxZ - minZ || 1);
    var k = snap ? 1 : Math.min(1, dt * GROUND_LERP);
    state.pos.y += (targetY - state.pos.y) * k;
    terrainRoll += (targetRoll - terrainRoll) * k;
    terrainPitch += (targetPitch - terrainPitch) * k;
    for (var j = 0; j < wheelRest.length; j++) {
      var ww = wheelRest[j];
      if (!ww.node) continue;
      var plane = state.pos.y + terrainRoll * ww.x - terrainPitch * ww.z;
      ww.node.position.y = ww.restY + (wheelH[j] - plane);
    }
    RC.bodyAttitude.update(dt, snap, state, latVel, bodyTilt, wheelRest, terrainPitch, terrainRoll, tuning.bodyRoll);
    if (contactShadow && exterior) {
      contactShadow.position.y = targetY - state.pos.y + 0.04;
      /* on a hill the shadow lies on the slope; road and kerb keep the
         flat shadow (wheelRidge says which ground won under each wheel) */
      shadowOnHill = false;
      for (var s = 0; s < wheelRidge.length; s++) if (wheelRidge[s]) shadowOnHill = true;
      if (shadowOnHill) contactShadow.position.y += 0.06; // clear ridges between wheel samples
      updateShadow();
    }
  }

  /* Keep the contact shadow on the ground and aligned with the
     heading: its wanted world orientation countered through the
     parent chain, so body lean never tilts or lifts it. On hill
     ground it also takes the terrain plane's tilt, so the slope does
     not cut it in a hard line; road and kerb keep it flat. */
  function updateShadow() {
    if (!contactShadow || !exterior) return;
    if (!shadowQ) {
      shadowQ = new THREE.Quaternion();
      shadowQParent = new THREE.Quaternion();
      shadowQWant = new THREE.Quaternion();
      shadowE = new THREE.Euler();
    }
    shadowE.set(0, state.heading, 0);
    shadowQWant.setFromEuler(shadowE);
    if (shadowOnHill) {
      /* terrain plane normal in car-local space is (-roll, 1, pitch) */
      shadowE.set(terrainPitch, 0, terrainRoll);
      shadowQ.setFromEuler(shadowE);
      shadowQWant.multiply(shadowQ);
    }
    shadowE.set(-Math.PI / 2, 0, 0);
    shadowQ.setFromEuler(shadowE);
    shadowQWant.multiply(shadowQ);
    exterior.getWorldQuaternion(shadowQParent);
    contactShadow.quaternion.copy(shadowQParent.invert()).multiply(shadowQWant);
  }

  /* Is this object still inside the world group? Taken parked cars are
     attached out of it (player.js enter) and round restore attaches them
     back at their own parking spot (player.js restoreTaken), so group
     membership - not the once-collected list - says whether a static
     obstacle exists right now. */
  function inWorld(o) {
    var p = o;
    while (p) {
      if (p.name === 'world') return true;
      p = p.parent;
    }
    return false;
  }

  /* Circle vs one oriented footprint: the deepest penetration of the
     collision circle at (cxp, czp) into o {x, z, cos, sin, hx, hz,
     bound}, or null when clear. The normal comes back in world space,
     out of the obstacle toward the car. Shared by the static
     footprints and the per-frame traffic footprints. */
  function circleHit(cxp, czp, o) {
    var dx = cxp - o.x, dz = czp - o.z;
    if (dx * dx + dz * dz > o.bound * o.bound) return null;
    /* only near hits pay the parent walk; dead entries (mesh taken out
       of the world group) never push */
    if (o.obj && !inWorld(o.obj)) return null;
    /* into the obstacle's local frame */
    var lx = dx * o.cos - dz * o.sin;
    var lz = dx * o.sin + dz * o.cos;
    var qx = clamp(lx, -o.hx, o.hx);
    var qz = clamp(lz, -o.hz, o.hz);
    var ddx = lx - qx, ddz = lz - qz;
    var d2 = ddx * ddx + ddz * ddz;
    if (d2 >= CAR_RADIUS * CAR_RADIUS) return null;
    var nlx, nlz, pen;
    if (d2 > 1e-6) {
      var d = Math.sqrt(d2);
      nlx = ddx / d; nlz = ddz / d; pen = CAR_RADIUS - d;
    } else {
      /* center inside the footprint: least-penetration axis */
      var ox = o.hx - Math.abs(lx), oz = o.hz - Math.abs(lz);
      if (ox < oz) { nlx = lx >= 0 ? 1 : -1; nlz = 0; pen = ox + CAR_RADIUS; }
      else { nlx = 0; nlz = lz >= 0 ? 1 : -1; pen = oz + CAR_RADIUS; }
    }
    /* normal back to world (out of the wall, toward the car) */
    return {
      pen: pen,
      nx: nlx * o.cos + nlz * o.sin,
      nz: -nlx * o.sin + nlz * o.cos
    };
  }

  /* Police deploy cruisers directly in the scene, outside both the
     static world and moving traffic. Refresh once per frame so a lifted
     block or a cruiser handed to the driver leaves no invisible wall. */
  var blockade = [];
  function collectBlockade() {
    blockade.length = 0;
    var children = root.parent && root.parent.children;
    var driven = drivenRoot();
    var fleet = RC.traffic && RC.traffic.vehicles;
    for (var i = 0; children && i < children.length; i++) {
      var mesh = children[i];
      if (!mesh.userData || !mesh.userData.roadblock || !mesh.visible || mesh === driven) continue;
      if (fleet && fleet.some(function (v) { return v.mesh === mesh; })) continue;
      blockade.push(mesh);
    }
  }

  /* The outline of the whole car vs one oriented footprint, for things as
     narrow as a porch post: they fit between the two circles and past
     the round ends, where the corners of the car are. Same answer as
     circleHit, plus the point (cx, cz) on the car's middle line that is
     nearest to the hit. */
  function bodyHit(o, sinH, cosH, size) {
    var dx = state.pos.x - o.x, dz = state.pos.z - o.z;
    var halfW = size ? size.x / 2 : BODY_HALF_W;
    var halfL = size ? size.z / 2 : BODY_HALF_L;
    var reach = size ? o.hx + o.hz + halfW + halfL : o.bound;
    if (dx * dx + dz * dz > reach * reach) return null;
    /* sideways and lengthways: of the footprint, then of the car */
    var axes = [[o.cos, -o.sin], [o.sin, o.cos], [cosH, -sinH], [sinH, cosH]];
    var best = null;
    for (var i = 0; i < 4; i++) {
      var ax = axes[i][0], az = axes[i][1];
      var gap = dx * ax + dz * az;
      var pen = o.hx * Math.abs(ax * o.cos - az * o.sin) +
        o.hz * Math.abs(ax * o.sin + az * o.cos) +
        halfW * Math.abs(ax * cosH - az * sinH) +
        halfL * Math.abs(ax * sinH + az * cosH) - Math.abs(gap);
      if (pen <= 0) return null;
      if (!best || pen < best.pen) {
        best = { pen: pen, nx: gap < 0 ? -ax : ax, nz: gap < 0 ? -az : az };
      }
    }
    var qx = clamp(dx * o.cos - dz * o.sin, -o.hx, o.hx);
    var qz = clamp(dx * o.sin + dz * o.cos, -o.hz, o.hz);
    var along = clamp((qx * o.cos + qz * o.sin - dx) * sinH +
      (qz * o.cos - qx * o.sin - dz) * cosH, -CAR_AXLE, CAR_AXLE);
    best.cx = state.pos.x + sinH * along;
    best.cz = state.pos.z + cosH * along;
    return best;
  }

  /* Traffic lights are one instanced mesh. World.js refills it for each
     picture, always with every post within 60 m of the camera, so the
     posts near the car are read from it as they stand. */
  var postBox = { x: 0, z: 0, cos: 1, sin: 0, hx: POLE_HALF, hz: POLE_HALF,
    bound: POLE_HALF * Math.SQRT2 + CAR_RADIUS };
  function signalPostHit(cxp, czp) {
    if (!signalPosts) return null;
    var at = signalPosts.instanceMatrix.array, best = null;
    for (var i = 0; i < signalPosts.count; i++) {
      postBox.x = at[i * 16 + 12];
      postBox.z = at[i * 16 + 14];
      var hit = circleHit(cxp, czp, postBox);
      if (hit && (!best || hit.pen > best.pen)) best = hit;
    }
    return best;
  }

  /* One moving vehicle as an oriented footprint, rebuilt each frame
     from the public traffic seam (RC.traffic.vehicles): they drive, so
     unlike the static obstacles they cannot be collected once. The
     mesh carries userData.size like every packed vehicle; the plain-box
     fallback body has none, so that body's own 1.9 x 4.4 m apply.
     Reuses one scratch object — the result is consumed at once. */
  var trafficBox = { x: 0, z: 0, cos: 1, sin: 0, hx: 0, hz: 0, bound: 0 };
  function trafficFootprint(v) {
    var size = (v.mesh.userData && v.mesh.userData.size) || { x: 1.9, z: 4.4 };
    var rot = v.mesh.rotation.y;
    trafficBox.x = v.x;
    trafficBox.z = v.z;
    trafficBox.cos = Math.cos(rot);
    trafficBox.sin = Math.sin(rot);
    trafficBox.hx = size.x / 2;
    trafficBox.hz = size.z / 2;
    trafficBox.bound = Math.sqrt(trafficBox.hx * trafficBox.hx + trafficBox.hz * trafficBox.hz) +
      CAR_AXLE + CAR_RADIUS + 1;
    return trafficBox;
  }

  /* A car the player left standing (the props list on RC.player): same
   * oriented footprint as a traffic vehicle, rebuilt each frame from the
   * mesh's current pose — props stand where they were left, and the list
   * only holds what stands now. No obj on the scratch box: props live at
   * scene level by design, so circleHit's in-world check must not apply.
   * Reuses one scratch object, consumed at once. */
  var propBox = { x: 0, z: 0, cos: 1, sin: 0, hx: 0, hz: 0, bound: 0 };
  function propFootprint(mesh) {
    var size = (mesh.userData && mesh.userData.size) || { x: 1.9, z: 4.4 };
    var rot = mesh.rotation.y;
    propBox.x = mesh.position.x;
    propBox.z = mesh.position.z;
    propBox.cos = Math.cos(rot);
    propBox.sin = Math.sin(rot);
    propBox.hx = size.x / 2;
    propBox.hz = size.z / 2;
    propBox.bound = Math.sqrt(propBox.hx * propBox.hx + propBox.hz * propBox.hz) +
      CAR_AXLE + CAR_RADIUS + 1;
    return propBox;
  }

  /* Room a rammed car can still roll into: centre distance to the
     nearest vehicle ahead in its lane, minus the follow distance
     traffic.js keeps. Null when the lane ahead is empty. */
  function roomAhead(v) {
    var vs = (RC.traffic && RC.traffic.vehicles) || [];
    var wrecks = (RC.traffic && RC.traffic.wrecks) || [];
    var best = null;
    for (var i = 0; i < vs.length + wrecks.length; i++) {
      var o = i < vs.length ? vs[i] : wrecks[i - vs.length];
      if (!o || o === v || (o.dead && !o.wreck)) continue;
      var ox = o.x - v.x, oz = o.z - v.z;
      var od = Math.sqrt(ox * ox + oz * oz);
      if (od < 0.01) continue;
      /* the follow gate's lane test: ahead along its forward, within
         2.5 m to the side */
      if (ox * v.fx + oz * v.fz > 0 && Math.abs(ox * -v.fz + oz * v.fx) < 2.5) {
        if (best === null || od < best) best = od;
      }
    }
    return best === null ? null : best - RAM_FOLLOW_DIST;
  }

  /* A rammed traffic car visibly reacts: a hit from behind pushes it
     forward so it rolls on (capped by the room left to the car ahead,
     so a ram into a queue never shoves it through the leader), a
     head-on hit still costs it speed, and the sideways shove eases
     over KNOCK_TIME with a little turn instead of jumping in one
     frame. Writes go to the public vehicle object, not to traffic.js
     — that module owns the recovery: it re-accelerates toward its
     target speed, eases the swerve back into the lane at 2.5 m/s, and
     adds v.knockYaw to the heading, so the car resumes its route on
     its own. Called at most once per crash report (0.3 s apart); a
     repeat report restarts the ease from the current swerve. (nx, nz)
     is the contact normal, out of the hit car toward the player. */
  function rammedVehicleReacts(v, impact, nx, nz) {
    var rvx = -v.fz, rvz = v.fx;           /* its right, as placeVehicle uses */
    var s = -(nx * rvx + nz * rvz);         /* the push is -n: away from the player */
    /* A dead-centre hit has no lateral part, but the car still swerves:
       toward its right, the road edge — the side its own avoidance
       uses — and never weaker than half the shove. */
    var side = (s < 0 ? -1 : 1) * Math.max(Math.abs(s), 0.5);
    var mag = side *
      clamp(impact * RAM_SWERVE_PER_IMPACT, RAM_SWERVE_MIN, RAM_SWERVE_MAX);
    /* The push along its own forward: positive means the hit came from
       behind and drives it forward. */
    var fwd = -(nx * v.fx + nz * v.fz);
    if (fwd > 0) {
      v.speed = (v.speed || 0) + fwd *
        clamp(impact * RAM_PUSH_PER_IMPACT, RAM_PUSH_MIN, RAM_PUSH_MAX);
      /* Never shove it into the car ahead: cap the speed at what it
         can still shed over the room left, on the same braking curve
         traffic.js follows, so a ram into a queue rolls the car up
         behind the leader instead of through it. An empty lane ahead
         leaves the push untouched. */
      var room = roomAhead(v);
      if (room !== null) {
        var cap = Math.sqrt(2 * RAM_BRAKE * Math.max(0, room));
        if (v.speed > cap) v.speed = cap;
      }
    } else {
      v.speed = Math.max(0, (v.speed || 0) -
        clamp(impact * RAM_SPEED_LOSS, RAM_SPEED_MIN, RAM_SPEED_MAX));
    }
    /* Register (or restart) the eased knock: the shove spreads over
       KNOCK_TIME and the little turn eases in with it, turning with
       the shove (positive rotation.y is a left turn, so a shove to
       its right turns the nose right, negative yaw). */
    var k = null;
    for (var i = 0; i < knocks.length; i++) if (knocks[i].v === v) k = knocks[i];
    if (!k) { k = { v: v }; knocks.push(k); }
    k.from = v.swerve || 0;
    k.to = k.from + mag;
    k.yawFrom = v.knockYaw || 0;
    /* the turn stays little even under sustained contact: the target
       is capped, not stacked */
    k.yawTo = clamp(k.yawFrom - Math.sign(mag) *
      Math.min(KNOCK_YAW_MAX, Math.abs(mag) * KNOCK_YAW_PER_M),
      -KNOCK_YAW_MAX, KNOCK_YAW_MAX);
    k.t = 0;
  }

  /* Ease the active knocks once per frame: the shove spreads over
     KNOCK_TIME and the turn eases in with it, then the turn eases back
     out while traffic.js recovers the swerve on its own. Mid-knock the
     swerve target is pinned to the current swerve (the same hold
     traffic.js uses for a pass lane) so its 2.5 m/s pull-back cannot
     eat the shove while it is being applied. */
  function easeKnocks(dt) {
    for (var i = knocks.length - 1; i >= 0; i--) {
      var k = knocks[i], v = k.v;
      if (!v || v.dead) { knocks.splice(i, 1); continue; }
      var duration = k.sideSpeed ? SIDE_TIME : KNOCK_TIME;
      var pushing = k.t < duration;
      k.t += dt;
      if (k.sideSpeed ? pushing : k.t < duration) {
        var p = Math.min(1, k.t / duration);
        /* Linear loss of sideways speed under tyre friction. */
        if (k.sideSpeed) p *= 2 - p;
        if (k.sideSpeed && v.turn) v.turn.sideHit = true;
        v.swerve = k.from + (k.to - k.from) * p;
        v.swerveTarget = v.swerve;
        v.knockYaw = k.yawFrom + (k.yawTo - k.yawFrom) * p;
      } else if (k.sideSpeed && (v.speed || 0) < SIDE_HOLD_SPEED) {
        /* a standing car cannot slide back sideways: it stays where it
           was shoved until it drives on */
        v.swerveTarget = v.swerve;
      } else {
        var y = v.knockYaw || 0;
        if (y !== 0) {
          var step = KNOCK_YAW_OUT * dt;
          v.knockYaw = Math.abs(y) <= step ? 0 : y - Math.sign(y) * step;
        }
        if (!v.knockYaw) knocks.splice(i, 1);
      }
    }
  }

  /* Two collision circles along the heading against the static
     footprints and the moving traffic. Only the single deepest contact
     is resolved per frame: accumulating both circles' pushes makes them
     cancel when the car is deep inside a footprint (front pushes back,
     rear pushes forward). The car is pushed out along the contact
     normal, the into-obstacle velocity component is removed (it slides
     along), and the impact is reported to the audio module with an
     intensity from the impact speed. A rammed traffic car loses speed
     and is shoved off its line; its own driving recovers it. Mutates
     pos/speed/latVel and the hit vehicle's speed/swerve. */
  function resolveImpacts() {
    var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
    var bestPen = 0, bnx = 0, bnz = 0, bestVeh = null, bestObj = null;
    var bestCx = 0, bestCz = 0;
    var vs = (RC.traffic && RC.traffic.vehicles) || [];
    var wrecks = (RC.traffic && RC.traffic.wrecks) || [];
    /* On foot RC.car.state rests inside the car he just left: traffic
       brakes for that place, so nothing may push it out. */
    var ps = RC.player && RC.player.state;
    var props = (ps && ps.mode === 'driving' && RC.player.props) || [];
    var driven = drivenRoot();
    var size = driven === root ? sedanSize : driven.userData.size;
    for (var r = 0; r < blockade.length; r++) {
      var block = bodyHit(propFootprint(blockade[r]), sinH, cosH, size);
      if (block && block.pen > bestPen) {
        bestPen = block.pen; bnx = block.nx; bnz = block.nz;
        bestCx = block.cx; bestCz = block.cz;
      }
    }
    for (var b = 0; b < obstacles.length; b++) {
      var body = obstacles[b].porch && bodyHit(obstacles[b], sinH, cosH);
      if (body && body.pen > bestPen) {
        bestPen = body.pen; bnx = body.nx; bnz = body.nz;
        bestCx = body.cx; bestCz = body.cz;
      }
    }
    for (var c = -1; c <= 1; c += 2) {
      var cxp = state.pos.x - sinH * CAR_AXLE * c;
      var czp = state.pos.z - cosH * CAR_AXLE * c;
      for (var i = 0; i < obstacles.length; i++) {
        if (obstacles[i].porch) continue;   /* done above */
        var hit = circleHit(cxp, czp, obstacles[i]);
        if (hit && hit.pen > bestPen) {
          bestPen = hit.pen; bnx = hit.nx; bnz = hit.nz; bestVeh = null;
          bestObj = obstacles[i].obj; bestCx = cxp; bestCz = czp;
        }
      }
      var post = signalPostHit(cxp, czp);
      if (post && post.pen > bestPen) {
        bestPen = post.pen; bnx = post.nx; bnz = post.nz; bestVeh = null;
        bestObj = null; bestCx = cxp; bestCz = czp;
      }
      for (var j = 0; j < vs.length + wrecks.length; j++) {
        var v = j < vs.length ? vs[j] : wrecks[j - vs.length];
        if (!v || (v.dead && !v.wreck) || !v.mesh || v.mesh === driven) continue;
        /* Test the complete outline once for a cruiser across the lane.
           Keep its traffic record for the normal shove and damage. */
        var cruiser = v.type === 'cruiser';
        if (cruiser && c > 0) continue;
        var vx = v.x - cxp, vz = v.z - czp;
        if (vx * vx + vz * vz > TRAFFIC_REACH * TRAFFIC_REACH) continue;
        var vhit = cruiser ? bodyHit(trafficFootprint(v), sinH, cosH, size) :
          circleHit(cxp, czp, trafficFootprint(v));
        if (vhit && vhit.pen > bestPen) {
          bestPen = vhit.pen; bnx = vhit.nx; bnz = vhit.nz;
          bestVeh = v.wreck ? null : v;   /* a wreck answers as a static obstacle */
          bestObj = null;
          bestCx = cruiser ? vhit.cx : cxp; bestCz = cruiser ? vhit.cz : czp;
        }
      }
      /* Cars the player left standing: solid where they stand now,
         tested like traffic but answered as static obstacles (no ram
         reaction — they do not drive). */
      for (var k = 0; k < props.length; k++) {
        var p = props[k];
        if (!p || !p.mesh) continue;
        var px = p.mesh.position.x - cxp, pz = p.mesh.position.z - czp;
        if (px * px + pz * pz > TRAFFIC_REACH * TRAFFIC_REACH) continue;
        var phit = circleHit(cxp, czp, propFootprint(p.mesh));
        if (phit && phit.pen > bestPen) {
          bestPen = phit.pen; bnx = phit.nx; bnz = phit.nz; bestVeh = null;
          bestObj = null; bestCx = cxp; bestCz = czp;
        }
      }
      /* Registered movables (the mission ambulance): solid where their
         mesh stands now, answered as static obstacles like props. */
      for (var q = 0; q < dynamicStatics.length; q++) {
        var ds = dynamicStatics[q];
        if (!ds || !ds.mesh) continue;
        var sx = ds.mesh.position.x - cxp, sz = ds.mesh.position.z - czp;
        if (sx * sx + sz * sz > TRAFFIC_REACH * TRAFFIC_REACH) continue;
        var shit = circleHit(cxp, czp, propFootprint(ds.mesh));
        if (shit && shit.pen > bestPen) {
          bestPen = shit.pen; bnx = shit.nx; bnz = shit.nz; bestVeh = null;
          bestObj = null; bestCx = cxp; bestCz = czp;
        }
      }
    }
    if (bestPen <= 0) return;
    state.contact = true;
    state.pos.x += bnx * bestPen;
    state.pos.z += bnz * bestPen;
    /* A takedown cruiser's first touch must be felt, not just seen: the
       nose swings toward the cruiser's side (the push lands on the
       rear) and the car loses a share of its speed. The deflection
       eases in through sideTurn, so a driver who steers against it
       stays on the road and one who does not runs off it. Once per
       touch - police.js clears the latch when a new attempt starts. */
    if (bestVeh && ps && ps.mode === 'driving' && !bestVeh.policeHitDone &&
        (bestVeh.directMode === 'ram' || bestVeh.directMode === 'pit')) {
      bestVeh.policeHitDone = true;
      state.speed *= 1 - POLICE_HIT_SPEED_LOSS;
      var nRight = bnx * cosH - bnz * sinH;
      var latOff = (bestVeh.x - state.pos.x) * cosH - (bestVeh.z - state.pos.z) * sinH;
      var yawSign = Math.abs(nRight) > 0.15 ? (nRight > 0 ? 1 : -1)
        : Math.abs(latOff) > 0.5 ? (latOff > 0 ? -1 : 1) : 1;
      sideTurn += yawSign * POLICE_HIT_TURN;
      if (RC.audio && typeof RC.audio.crash === 'function') {
        try { RC.audio.crash(POLICE_HIT_SOUND); } catch (e) {}
      }
    }
    /* Resolve contact in world space before projecting back onto the car. */
    var wvx = -sinH * state.speed + cosH * latVel;
    var wvz = -cosH * state.speed - sinH * latVel;
    var vn = wvx * bnx + wvz * bnz;
    if (vn >= 0) return;                 /* already moving out: no impact */
    var impact = -vn;
    var now = (window.performance && performance.now ? performance.now() : Date.now()) / 1000;
    var report = impact > CRASH_MIN_IMPACT && now - lastCrashReport > CRASH_REPORT_GAP;
    var rearRam = false, sideHit = false;
    var turn = 0;
    var relativeVn = vn;
    var tvx = 0, tvz = 0;
    if (bestVeh && impact > CRASH_MIN_IMPACT) {
      var fwd = -(bnx * bestVeh.fx + bnz * bestVeh.fz);
      /* A corner can have a small forward component even on a broadside. */
      sideHit = Math.abs(fwd) < Math.SQRT1_2;
      if (!sideHit && fwd > 0) {
        rearRam = true;
        tvx = bestVeh.fx * (bestVeh.speed || 0);
        tvz = bestVeh.fz * (bestVeh.speed || 0);
        relativeVn = (wvx - tvx) * bnx + (wvz - tvz) * bnz;
      }
    }
    var knock = null;
    if (bestVeh && (sideHit || report)) {
      for (var j = 0; j < knocks.length; j++) {
        if (knocks[j].v === bestVeh) knock = knocks[j];
      }
      if (sideHit && knock && knock.sideSpeed && knock.t < SIDE_TIME) report = false;
    }
    if (report) {
      if (knock) knock.sideSpeed = 0;
      lastCrashReport = now;
      if (bestVeh) rammedVehicleReacts(bestVeh, impact, bnx, bnz);
    }
    if (sideHit) {
      /* Traffic advances only after all player substeps. While its knock
         is in progress, slide against that moving side, not a fixed wall. */
      var side = bnx * bestVeh.fz - bnz * bestVeh.fx;
      if (report) {
        /* rammedVehicleReacts reuses an active knock or appends one. */
        knock = knock || knocks[knocks.length - 1];
        var shared = Math.min(impact * RAM_PLAYER_CARRY, RAM_PUSH_MAX);
        knock.sideSpeed = side * shared;
        knock.to = knock.from + knock.sideSpeed * SIDE_TIME / 2;
        /* Deflect along the slide, or with cross traffic on a square hit. */
        var right = bnx * cosH - bnz * sinH;
        var across = bestVeh.fx * cosH - bestVeh.fz * sinH;
        var deflect = Math.abs(right) > 0.1 ? right : across;
        turn = -Math.sign(state.speed * deflect) *
          Math.min(SIDE_TURN_MAX, shared * 0.016);
      }
      var carry = knock && knock.sideSpeed && knock.t < SIDE_TIME ?
        Math.max(0, knock.sideSpeed * side * (1 - knock.t / SIDE_TIME)) : 0;
      var loss = Math.max(0, impact - carry);
      wvx += bnx * loss;
      wvz += bnz * loss;
    } else if (rearRam && relativeVn < 0) {
      /* Keep half of the closing speed, then do not leave the player
         closing on the car after its existing push. This prevents a
         second full impact on the next frame. */
      wvx -= bnx * relativeVn * (1 - RAM_PLAYER_CARRY);
      wvz -= bnz * relativeVn * (1 - RAM_PLAYER_CARRY);
      var postTvx = bestVeh.fx * (bestVeh.speed || 0);
      var postTvz = bestVeh.fz * (bestVeh.speed || 0);
      var postRelative = (wvx - postTvx) * bnx + (wvz - postTvz) * bnz;
      if (postRelative < 0) {
        wvx -= bnx * postRelative;
        wvz -= bnz * postRelative;
      }
    } else if (!rearRam) {
      wvx -= bnx * vn;
      wvz -= bnz * vn;
    }
    /* A rear-ram contact that is no longer closing relative to the car
       (it pulled away or matches speed - typically the next movement
       substep of the same frame, before traffic.js has moved the car)
       keeps the player's speed: the push-out above already separated
       them, and taking all speed here dead-stopped rear rams whenever
       the frame was split into substeps. */
    state.speed = wvx * -sinH + wvz * -cosH;
    latVel = wvx * cosH + wvz * -sinH;
    if (turn) sideTurn = turn;
    if (report) {
      var dmg = Math.min(COLLISION_DAMAGE_MAX,
        Math.max(0, impact - CRASH_MIN_IMPACT) * COLLISION_DAMAGE_PER_MS);
      if (dmg > 0) {
        damageHealth(drivenRoot(), dmg);
        if (bestVeh && bestVeh.mesh) damageHealth(bestVeh.mesh, dmg);
      }
      crashVisuals(impact, bnx, bnz, bestPen, bestCx, bestCz, bestVeh, bestObj,
        rearRam ? -relativeVn : null);
    }
    if (report && RC.audio && typeof RC.audio.crash === 'function') {
      RC.audio.crash(clamp(impact / CRASH_FULL_IMPACT, 0.12, 1));
    }
  }

  /* A person hit is soft — the body yields, so unlike a wall there is
     no push-out — but the impact is felt: a sharp speed loss, the
     contact flag and the crash sound. pedestrians.js calls this when the car runs
     a walker down; that module owns the fall and blood. */
  function personImpact() {
    var impact = Math.abs(state.speed);
    state.speed *= 0.85;
    state.contact = true;
    if (impact > CRASH_MIN_IMPACT && RC.audio && typeof RC.audio.crash === 'function') {
      RC.audio.crash(clamp(impact / CRASH_FULL_IMPACT, 0.12, 1));
    }
  }

  function interpolate(c, v) {
    if (v <= c[0][0]) return c[0][1];
    for (var i = 1; i < c.length; i++) {
      if (v <= c[i][0]) {
        var t = (v - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
        return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t;
      }
    }
    return c[c.length - 1][1];
  }

  /* Remaining lateral acceleration at an axle after drive or braking,
     expressed per kg of total vehicle mass. */
  function lateralGrip(limit, used) {
    return Math.sqrt(Math.max(0, limit * limit - used * used));
  }

  /* Match the concrete pads built by garage.js and dealership.js. */
  function onForecourt(pos) {
    var garage = RC.data.pois && RC.data.pois.garage;
    return (garage && Math.abs(pos.x - garage.x - 3) <= 3 && Math.abs(pos.z - garage.z) <= 8) ||
      (Math.abs(pos.x - 125) <= 19 && Math.abs(pos.z + 200) <= 22);
  }

  function buildInterior() {
    var g = new THREE.Group();
    g.name = 'car-interior';
    if (!RC.models || !RC.models.cockpit) return g;
    var c = RC.models.cockpit;
    var dash = c.dashboard();
    gaugeUpdate = dash.userData.updateGauges || null;
    g.add(dash);
    var wheelGroup = c.wheel();
    wheelSpin = wheelGroup.userData.wheel || null;
    g.add(wheelGroup);
    g.add(c.seat());
    var passenger = c.seat();
    passenger.position.x = 0.56;
    g.add(passenger);
    g.add(c.frame());
    g.visible = false;
    return g;
  }

  /* Tyre marks and wheelspin smoke (RC.models.skid, when loaded). The
     skid module paints four rubber and four smoke maps lazily and
     shares them; effects own only their geometry and material, so
     recycling disposes those and never a map. Marks are world-space
     ribbon pieces recycled through a fixed ring and smoke is a fixed
     sprite pool, so a long drift adds no new textures. */
  function disposeMark(group) {
    if (!group) return;
    group.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    if (group.parent) group.parent.remove(group);
  }

  function skidInit(scene) {
    skidScene = scene;
    skidApi = (RC.models && RC.models.skid) || null;
    if (!skidApi) return;
    /* Paint the shared maps while the game loads: the pool seeds cover
       the four smoke kinds, spread preload segments the rubber kinds. */
    for (var i = 0; i < PUFF_COUNT; i++) {
      var puff = skidApi.smokePuff(0.7, PUFF_OPACITY, i);
      puff.visible = false;
      puff.userData.life = 0;
      scene.add(puff);
      puffPool.push(puff);
    }
    for (var k = 0; k < 16; k++) {
      disposeMark(skidApi.segment(k * 3.1, k * 1.7,
        k * 3.1 + 1.3, k * 1.7 + 0.9, MARK_WIDTH, 0.5));
    }
    /* One mark and one puff stay in the scene for good, too faint to
       see, so their shaders are built while loading and never dropped. */
    warmMark = skidApi.strip([[0, 0], [0, 1]], 0.01, 0);
    warmMark.traverse(function (o) { o.frustumCulled = false; });
    warmMark.position.y = -3;
    scene.add(warmMark);
    var warmPuff = skidApi.smokePuff(0.01, 0, 0);
    warmPuff.frustumCulled = false;
    warmPuff.position.y = -3;
    scene.add(warmPuff);
  }

  function skidClear() {
    for (var i = 0; i < markPool.length; i++) disposeMark(markPool[i]);
    markPool = [];
    markNext = 0;
    for (var j = 0; j < markPts.length; j++) {
      markPts[j] = [];
      markLen[j] = 0;
    }
    for (var k = 0; k < puffPool.length; k++) {
      puffPool[k].visible = false;
      puffPool[k].userData.life = 0;
    }
  }

  function addMark(group) {
    if (!group || !group.children.length) return;
    skidScene.add(group);
    if (markPool.length < MARK_COUNT) {
      markPool.push(group);
      return;
    }
    disposeMark(markPool[markNext]);
    markPool[markNext] = group;
    markNext = (markNext + 1) % MARK_COUNT;
  }

  function emitPuff(x, z) {
    var puff = puffPool[puffNext];
    puffNext = (puffNext + 1) % puffPool.length;
    puff.position.set(x, 0.12, z);
    puff.scale.set(0.7, 0.7, 1);
    puff.material.opacity = PUFF_OPACITY;
    puff.userData.life = PUFF_LIFE;
    puff.visible = true;
  }

  /* World position of a wheel's contact patch, the same transform as
     the ground sampling under it. */
  function wheelWorld(i, out) {
    var w = wheelRest[i];
    var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
    out.x = state.pos.x + w.x * cosH + w.z * sinH;
    out.z = state.pos.z - w.x * sinH + w.z * cosH;
    return out;
  }

  function skidUpdate(dt, driving) {
    if (!skidApi || !skidScene) return;
    /* Smoke colour is chosen when a puff is created; repaint the pool
       when day turns to night so a pool built by day does not stay
       light after dark. */
    var night = !!(RC.daycycle && RC.daycycle.isNight && RC.daycycle.isNight());
    if (night !== skidNight) {
      skidNight = night;
      var col = night ? 0x4a5468 : 0xf0f2f3;
      for (var p = 0; p < puffPool.length; p++) {
        puffPool[p].material.color.setHex(col);
      }
    }
    for (var q = 0; q < puffPool.length; q++) {
      var puff = puffPool[q];
      if (puff.userData.life <= 0) continue;
      puff.userData.life -= dt;
      if (puff.userData.life <= 0) {
        puff.visible = false;
        continue;
      }
      var age = 1 - puff.userData.life / PUFF_LIFE;
      puff.material.opacity = PUFF_OPACITY * (1 - age);
      var s = 0.7 * (1 + 2 * age);
      puff.scale.set(s, s, 1);
      puff.position.y += dt * 0.45;
    }
    /* Only the player's own sedan leaves marks, and only on paved
       ground: grass deforms under a tyre, so it takes neither rubber
       nor white tyre smoke. A hidden root means he drives a foreign
       car whose wheels these are not. Front wheels mark under drive
       slip, rear wheels under a handbrake or power slide. */
    var active = driving && root && root.visible && !groundGrass;
    var frontOn = active && driveSlip > LAUNCH_SLIP_MAX;
    var rearOn = active && ((state.handbrake && Math.abs(state.speed) > 1.5) ||
      (sliding && Math.abs(latVel) > 1.2));
    var wp = { x: 0, z: 0 };
    /* Timed, not per frame: the pool lasts a full puff life for two wheels. */
    puffWait -= dt;
    var puffNow = puffWait <= 0;
    if (puffNow) puffWait = PUFF_LIFE * 2 / PUFF_COUNT;
    var backX = Math.sin(state.heading), backZ = Math.cos(state.heading);
    /* Piece length follows speed: a fifth of a second of travel, never
       shorter than 1.5 m, so the end fades of neighbouring pieces stay
       rare and a slow slide leaves a continuous mark, not a dashed one. */
    var target = clamp(state.groundSpeed * 0.2, 1.5, 3.0);
    for (var i = 0; i < wheelRest.length && i < 4; i++) {
      var w = wheels[i];
      var axle = w && w.userData ? w.userData.axle : null;
      var front = axle ? axle === 'front' : wheelRest[i].z < 0;
      var on = front ? frontOn : rearOn;
      wheelWorld(i, wp);
      if (on) {
        var pts = markPts[i];
        if (pts.length) {
          var lp = pts[pts.length - 1];
          markLen[i] += Math.hypot(wp.x - lp[0], wp.z - lp[1]);
        }
        pts.push([wp.x, wp.z]);
        if (pts.length > 240) pts.shift();
        if (puffNow) {
          /* behind and just outside the tyre, or the body hides it */
          var out = wheelRest[i].x < 0 ? -0.45 : 0.45;
          emitPuff(wp.x + backX * 0.35 + backZ * out,
            wp.z + backZ * 0.35 - backX * out);
        }
        if (markLen[i] >= target && pts.length >= 2) {
          addMark(skidApi.strip(pts, MARK_WIDTH, 0.6));
          /* Keep the last 0.45 m: the next piece's end fade then lands
             exactly on this one's, and two complementary smoothstep
             fades sum to full density instead of leaving a pale joint
             that reads as a dashed trail on grass. */
          var keep = [pts[pts.length - 1]], back = 0;
          for (var k = pts.length - 2; k >= 0 && back < 0.45; k--) {
            back += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
            keep.unshift(pts[k]);
          }
          markPts[i] = keep;
          markLen[i] = 0;
        }
      } else if (markPts[i].length) {
        if (markPts[i].length >= 2) {
          addMark(skidApi.strip(markPts[i], MARK_WIDTH, 0.6));
        }
        markPts[i] = [];
        markLen[i] = 0;
      }
    }
  }

  /* Crash damage: concatenates indexed and non-indexed geometries that
     share a material into one buffer, so a merged part draws once per
     material. Source clones are disposed after their data is copied. */
  function mergeGeoms(list) {
    var pos = [], norm = [], uv = [], idx = [], offset = 0;
    for (var i = 0; i < list.length; i++) {
      var g = list[i], p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
      for (var v = 0; v < p.count; v++) {
        pos.push(p.getX(v), p.getY(v), p.getZ(v));
        norm.push(n.getX(v), n.getY(v), n.getZ(v));
        if (u) uv.push(u.getX(v), u.getY(v)); else uv.push(0, 0);
      }
      if (g.index) {
        for (var k = 0; k < g.index.count; k++) idx.push(g.index.getX(k) + offset);
      } else {
        for (var k2 = 0; k2 < p.count; k2++) idx.push(k2 + offset);
      }
      offset += p.count;
      g.dispose();
    }
    var out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    out.setIndex(idx);
    return out;
  }

  /* Bakes a crashPart group into one mesh per material, in the part's
     own frame (the group origin is the surviving fastener). */
  function mergePart(group) {
    group.updateMatrixWorld(true);
    var byMat = [];
    group.traverse(function (o) {
      if (!o.isMesh) return;
      var g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      var entry = null;
      for (var i = 0; i < byMat.length; i++) {
        if (byMat[i].material === o.material) entry = byMat[i];
      }
      if (!entry) {
        entry = { material: o.material, geoms: [] };
        byMat.push(entry);
      }
      entry.geoms.push(g);
    });
    return byMat.map(function (e) {
      return { geometry: mergeGeoms(e.geoms), material: e.material };
    });
  }

  function decalMaterial(map) {
    return new THREE.MeshStandardMaterial({
      map: map, transparent: true, roughness: 1, metalness: 0,
      depthWrite: false, polygonOffset: true,
      polygonOffsetFactor: -4, polygonOffsetUnits: -4
    });
  }

  function buildDamageAssets() {
    var dec = RC.models && RC.models.decals;
    var veh = RC.models && RC.models.vehicles;
    if (dec && typeof dec.dentTexture === 'function') {
      decalGeo = new THREE.PlaneGeometry(1, 1);
      for (var i = 0; i < 3; i++) {
        dentMats.push(decalMaterial(dec.dentTexture(i * 7 + 1)));
      }
      if (RC.wallImpact) {
        impactMats = [RC.wallImpact.plaster, RC.wallImpact.brick].map(function (mark) {
          var m = decalMaterial(mark.texture());
          m.color.setHex(0xaaaaaa);
          return m;
        });
      }
    }
    if (veh && typeof veh.crashPart === 'function') {
      partModels = { wheel: mergePart(veh.crashPart('wheel')) };
    }
    buildPanels();
  }

  /* Cuts the panels out of the own sedan's body, once. A simple sedan
     without the packed body keeps its one piece. */
  function buildPanels() {
    var cutter = RC.models && RC.models.sedanParts;
    var packed = false;
    exterior.traverse(function (o) { if (o.name === 'body-paint') packed = true; });
    if (!cutter || !packed) return;
    var pivots = cutter.attach(exterior.children[0]);
    panels = {};
    Object.keys(PANELS).forEach(function (name) {
      var pivot = pivots[name], box = new THREE.Box3();
      pivot.children.forEach(function (o) {
        if (!o.isMesh) return;
        /* the arrest scene opens the door in all skins called body... */
        o.name = 'body-' + o.name;
        o.geometry.computeBoundingBox();
        box.union(o.geometry.boundingBox.clone().translate(o.position));
      });
      var center = box.getCenter(new THREE.Vector3());
      var size = box.getSize(new THREE.Vector3());
      var ground = flattest(pivot, center, PANELS[name].lie);
      panels[name] = { pivot: pivot, center: center, lie: ground.turn,
        half: ground.half, hangs: false,
        reach: Math.max(size.x * (PANELS[name].lie ? 0 : 1), size.z) / 2 + 0.05 };
    });
  }

  /* How a torn-off panel rests: tipped to where it is lowest, because a
     hood keeps its slope and would stand on its front edge. half is the
     height of its center over the ground then. */
  function flattest(pivot, center, lie) {
    var v = new THREE.Vector3(), best = null;
    for (var tip = -0.4; tip <= 0.41; tip += 0.05) {
      var turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(tip, 0, lie));
      var low = Infinity, high = -Infinity;
      pivot.children.forEach(function (o) {
        if (!o.isMesh) return;
        var at = o.geometry.attributes.position;
        for (var i = 0; i < at.count; i++) {
          v.fromBufferAttribute(at, i).add(o.position).sub(center).applyQuaternion(turn);
          low = Math.min(low, v.y);
          high = Math.max(high, v.y);
        }
      });
      if (!best || high - low < best.height) best = { turn: turn, half: -low, height: high - low };
    }
    return best;
  }

  var DECAL_FWD = null;
  /* One decal quad on a parent, oriented along a world normal. The
     list is capped: the oldest decal is removed (geometry and
     materials are shared, so removal disposes nothing). */
  function addDecal(list, max, mats, parent, wx, wy, wz, nx, ny, nz, size, seed, name, height) {
    if (!decalGeo || !mats.length || !parent) return;
    if (!DECAL_FWD) DECAL_FWD = new THREE.Vector3(0, 0, 1);
    freshChain(parent);
    var q = new THREE.Quaternion();
    parent.getWorldQuaternion(q).invert();
    var local = parent.worldToLocal(new THREE.Vector3(wx, wy, wz));
    var n = new THREE.Vector3(nx, ny, nz).applyQuaternion(q).normalize();
    var mesh = new THREE.Mesh(decalGeo, mats[Math.abs(seed) % mats.length]);
    mesh.name = name;
    mesh.position.copy(local);
    mesh.quaternion.setFromUnitVectors(DECAL_FWD, n);
    mesh.scale.set(size, height || size, 1);
    mesh.renderOrder = 1;
    parent.add(mesh);
    list.push(mesh);
    if (list.length > max) {
      var old = list.shift();
      if (old.parent) old.parent.remove(old);
    }
  }

  /* Spawns a shared-geometry clone of the merged wheel that falls,
     tumbles and comes to rest on the ground. */
  function spawnPart(x, y, z, nx, nz, impact) {
    if (!partModels || !partModels.wheel) return;
    var scene = root && root.parent;
    if (!scene) return;
    var g = new THREE.Group();
    g.name = 'looseWheel';
    var model = partModels.wheel;
    for (var i = 0; i < model.length; i++) {
      g.add(new THREE.Mesh(model[i].geometry, model[i].material));
    }
    g.position.set(x, y, z);
    scene.add(g);
    var h = Math.sin(x * 12.9898 + z * 78.233 + impact * 37.719) * 43758.5453;
    var rnd = h - Math.floor(h);
    var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
    addPart({
      mesh: g, lie: WHEEL_LIE, half: 0.10,
      vx: -sinH * state.speed * 0.35 + nx * impact * 0.22 + (rnd - 0.5) * 1.5,
      vy: 1.4 + impact * 0.12 + rnd,
      vz: -cosH * state.speed * 0.35 + nz * impact * 0.22 + (rnd - 0.5) * 1.5,
      ax: (rnd - 0.5) * 9, ay: (rnd - 0.5) * 6, az: (rnd - 0.5) * 9,
      bounces: 0, rest: false, settle: 0, flat: null
    });
  }

  function addPart(part) {
    parts.push(part);
    if (parts.length > PART_MAX) {
      var old = parts.shift();
      if (old.mesh.parent) old.mesh.parent.remove(old.mesh);
    }
  }

  function updateParts(dt) {
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], m = p.mesh, w = p.wall;
      if (w && p.settle < 1) {
        var gap = (m.position.x - w.x) * w.nx + (m.position.z - w.z) * w.nz;
        var push = Math.max(0, w.reach - gap) * Math.min(1, dt * 6);
        m.position.x += w.nx * push;
        m.position.z += w.nz * push;
      }
      if (p.rest) {
        /* Settle onto a flat lie: a wheel standing on edge reads as a
           bug, so ease the axle upright (local X to world Y); a door
           comes down on its inside, the other panels lie as they were. */
        if (p.settle < 1) {
          if (!p.flat) {
            var yaw = Math.atan2(m.position.x - state.pos.x, m.position.z - state.pos.z);
            p.flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
              .multiply(p.lie);
          }
          var ease = Math.min(1, dt * 2.5 / (1 - p.settle));
          p.settle = Math.min(1, p.settle + dt * 2.5);
          m.quaternion.slerp(p.flat, ease);
          var restY = groundHeight(m.position.x, m.position.z) + p.half;
          m.position.y += (restY - m.position.y) * ease;
        }
        continue;
      }
      p.vy -= PART_GRAVITY * dt;
      var m = p.mesh;
      m.position.x += p.vx * dt;
      m.position.y += p.vy * dt;
      m.position.z += p.vz * dt;
      m.rotation.x += p.ax * dt;
      m.rotation.y += p.ay * dt;
      m.rotation.z += p.az * dt;
      var floor = groundHeight(m.position.x, m.position.z) + 0.18;
      if (m.position.y <= floor) {
        m.position.y = floor;
        if (p.bounces < 2 && Math.abs(p.vy) > 1.2) {
          p.vy = -p.vy * 0.32;
          p.vx *= 0.55; p.vz *= 0.55;
          p.ax *= 0.5; p.ay *= 0.5; p.az *= 0.5;
          p.bounces++;
        } else {
          p.vx = p.vy = p.vz = p.ax = p.ay = p.az = 0;
          p.rest = true;
        }
      }
    }
  }

  /* Hides the wheel nearest the contact and sends a clone tumbling.
     Works on the player's sedan and on a rammed traffic car (their
     models expose the same wheel pivots). */
  function detachWheel(carX, carZ, nx, nz, impact, veh, rearHit) {
    if (!partModels || !partModels.wheel) return;
    var list = null, lostMax = 0;
    if (veh && veh.mesh && veh.mesh.userData && veh.mesh.userData.wheels) {
      list = veh.mesh.userData.wheels;
      lostMax = 1;
    } else if (root && root.visible) {
      /* Only the visibly driven own sedan loses its wheels; while he
         drives a foreign car root is hidden and these are not his. */
      list = wheels;
      lostMax = WHEELS_LOST_MAX;
    }
    if (!list || !list.length) return;
    var already = 0;
    for (var j = 0; j < lostPivots.length; j++) {
      if (list.indexOf(lostPivots[j]) >= 0) already++;
    }
    if (already >= lostMax) return;
    var best = -1, bestD = Infinity, bx = 0, bz = 0;
    var wp = new THREE.Vector3();
    for (var i = 0; i < list.length; i++) {
      var w = list[i];
      if (!w.visible) continue;
      w.getWorldPosition(wp);
      var d = (wp.x - carX) * (wp.x - carX) + (wp.z - carZ) * (wp.z - carZ);
      if (d < bestD) { bestD = d; best = i; bx = wp.x; bz = wp.z; }
    }
    /* A bumper hit should not throw a wheel clear across the boot.
       Only a rear corner crushed into the wheel can dislodge it. */
    if (best < 0 || (rearHit && bestD > 0.65 * 0.65)) return;
    list[best].getWorldPosition(wp);
    var car = list === wheels ? root : veh.mesh;
    dents = dents.filter(function (d) {
      var owner = d.parent;
      while (owner && owner !== car) owner = owner.parent;
      if (!owner || d.getWorldPosition(new THREE.Vector3()).distanceTo(wp) > WHEEL_DENT_RADIUS) return true;
      d.parent.remove(d);
      return false;
    });
    list[best].visible = false;
    lostPivots.push(list[best]);
    spawnPart(bx, 0.34, bz, nx, nz, impact);
  }

  /* Loosens or tears off the panel that took the hit. The next one on
     that side only comes loose: a car falls apart crash by crash. */
  function damagePanels(nx, nz, impact, cx, cz) {
    if (!panels || !root.visible || impact < LOOSEN_IMPACT) return;
    var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
    var ahead = nx * sinH + nz * cosH, right = -nx * cosH + nz * sinH;
    var side = Math.abs(ahead) >= Math.abs(right) ? (ahead > 0 ? 'front' : 'rear') :
      (right > 0 ? 'right' : 'left');
    var left = PANELS_AT[side].filter(function (name) { return panels[name].pivot.visible; });
    if (!left.length) return;
    if (panels[left[0]].hangs || impact >= DETACH_IMPACT) {
      dropPanel(left.shift(), nx, nz, impact, cx, cz);
      if (!left.length || impact < DETACH_IMPACT) return;
    }
    panels[left[0]].hangs = true;
  }

  function dropPanel(name, nx, nz, impact, cx, cz) {
    var p = panels[name], scene = root.parent;
    freshChain(p.pivot);
    var at = p.pivot.localToWorld(p.center.clone());
    /* no dent may float where the panel was, or fall with it */
    dents = dents.filter(function (d) {
      if (d.parent !== p.pivot && (d.parent !== bodyTilt ||
          d.getWorldPosition(new THREE.Vector3()).distanceTo(at) > 1.1)) return true;
      d.parent.remove(d);
      return false;
    });
    var g = new THREE.Group(), skin = p.pivot.clone();
    g.name = 'loosePanel';
    skin.position.copy(p.center).negate();
    skin.rotation.set(0, 0, 0);
    g.add(skin);
    g.position.copy(at);
    p.pivot.getWorldQuaternion(g.quaternion);
    p.pivot.getWorldScale(g.scale);
    p.pivot.visible = false;
    p.hangs = false;
    lostPivots.push(p.pivot);
    scene.add(g);
    /* off to one side along the obstacle, clear of the car */
    var toss = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 1.2);
    var carry = state.speed * 0.35;
    addPart({
      /* the face of the obstacle: the panel stays on this side of it */
      wall: { nx: nx, nz: nz, x: cx - nx * CAR_RADIUS, z: cz - nz * CAR_RADIUS, reach: p.reach },
      mesh: g, lie: p.lie, half: p.half * g.scale.y,
      vx: -Math.sin(state.heading) * carry + nx * 0.6 - nz * toss,
      vy: 1.6 + impact * 0.1,
      vz: -Math.cos(state.heading) * carry + nz * 0.6 + nx * toss,
      ax: (Math.random() - 0.5) * 7, ay: (Math.random() - 0.5) * 5, az: (Math.random() - 0.5) * 7,
      bounces: 0, rest: false, settle: 0, flat: null
    });
  }

  /* A loose panel hangs open and rattles with the speed. */
  function updatePanels(dt) {
    if (!panels) return;
    swingT += dt;
    var shake = Math.min(1, Math.abs(state.speed) / 20) * 0.05;
    for (var name in panels) {
      var p = panels[name];
      if (!p.hangs) continue;
      var axis = PANELS[name].axis;
      var to = PANELS[name].open + shake * Math.sin(swingT * 11);
      p.pivot.rotation[axis] += (to - p.pivot.rotation[axis]) * Math.min(1, dt * 9);
    }
  }

  /* The panel of the own car this mesh belongs to, or null. */
  function panelOf(o) {
    while (o && panels) {
      for (var name in panels) if (panels[name].pivot === o) return o;
      o = o.parent;
    }
    return null;
  }

  function closePanels() {
    for (var name in panels || {}) {
      panels[name].hangs = false;
      panels[name].pivot.rotation.set(0, 0, 0);
    }
  }

  var crashRay = null;
  /* matrixWorld only refreshes at render, but impacts resolve inside
     the physics substeps — refresh the ancestor chain so rays and
     world-to-local conversions use this frame's transform. Raycast
     targets also need their subtree refreshed (updateMatrixWorld). */
  function freshChain(o) {
    var chain = [], p = o;
    while (p) { chain.unshift(p); p = p.parent; }
    for (var i = 0; i < chain.length; i++) {
      var n = chain[i];
      n.updateMatrix();
      if (n.parent) n.matrixWorld.multiplyMatrices(n.parent.matrixWorld, n.matrix);
      else n.matrixWorld.copy(n.matrix);
    }
  }

  /* First surface hit along a horizontal ray, in world space, skipping
     our own decals and loose parts. Used once per reported crash to
     land decals exactly on the visual surface — the collision circle
     edge floats off the bodywork and inside walls. */
  function surfacePoint(ox, oy, oz, dx, dz, target) {
    if (!crashRay) crashRay = new THREE.Raycaster();
    freshChain(target);
    target.updateMatrixWorld(true);
    crashRay.set(new THREE.Vector3(ox, oy, oz), new THREE.Vector3(dx, 0, dz).normalize());
    crashRay.near = 0;
    crashRay.far = 6;
    var hits = crashRay.intersectObject(target, true);
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i];
      if (!h.face) continue;
      /* a ray also meets hidden things: panels and wheels that are gone */
      var shown = h.object;
      while (shown && shown.visible && shown !== target) shown = shown.parent;
      /* Cockpit view hides the entire target, but it still takes damage. */
      if (shown !== target) continue;
      var panel = panelOf(h.object);
      if (h.object.name === 'crashDent' || h.object.name === 'wallMark' ||
          h.object.name === 'looseWheel') continue;
      var q = h.object.getWorldQuaternion(new THREE.Quaternion());
      var n = h.face.normal.clone().applyQuaternion(q);
      return { x: h.point.x, y: h.point.y, z: h.point.z, nx: n.x, ny: n.y, nz: n.z,
        object: h.object, panel: panel };
    }
    return null;
  }

  /* Where a mark fits on the wall the car ran into: the nearest place
     to the contact with nothing but solid wall under all of the mark,
     or null. The walls stand on the footprint; doors, plinths, signs
     and framed windows stand in front of it. The other windows are
     only painted in the repeating facade picture (buildings.js
     facadeMat): two by two in each, frame included at 11 to 53 of 64
     across and 11 to 57 up. */
  function wallSpot(obj, cx, cz, nx, nz) {
    if (!crashRay) crashRay = new THREE.Raycaster();
    freshChain(obj);
    obj.updateMatrixWorld(true);
    var body = obj.levels ? obj.levels[0].object : obj;
    var at = obj.worldToLocal(new THREE.Vector3(cx, 0, cz));
    var out = new THREE.Vector3(nx, 0, nz)
      .transformDirection(obj.matrixWorld.clone().invert());
    var facesZ = Math.abs(out.z) > Math.abs(out.x);
    out.set(facesZ ? 0 : Math.sign(out.x), 0, facesZ ? Math.sign(out.z) : 0);
    var size = obj.userData.size;
    var wall = (facesZ ? size.z : size.x) / 2, end = (facesZ ? size.x : size.z) / 2;
    var mid = clamp(facesZ ? at.x : at.z, -end, end);
    var seen = {}, from = 3;
    /* A home has a porch in front of its wall, and its walls need not stand
       at the edge of its size: take the wall from the plan, and look from
       inside the porch. A wall the car did not reach gets no mark. */
    if (obj.userData.plan) {
      var side0 = facesZ ? out.z : out.x, best = -Infinity;
      obj.userData.plan.outline.forEach(function (c, i, all) {
        var e = all[(i + 1) % all.length], k = facesZ ? 1 : 0, m = 1 - k;
        if (c[k] === e[k] && mid >= Math.min(c[m], e[m]) && mid <= Math.max(c[m], e[m])) {
          best = Math.max(best, c[k] * side0);
        }
      });
      if (Math.abs(best - wall) > 0.5) return null;
      wall = best;
      from = 1;
    }

    function place(along, y, off) {
      return new THREE.Vector3(facesZ ? along : out.x * (wall + off), y,
        facesZ ? out.z * (wall + off) : along).applyMatrix4(obj.matrixWorld);
    }
    function solid(along, y) {
      var key = Math.round(along * 100) + ',' + Math.round(y * 100);
      if (key in seen) return seen[key];
      crashRay.set(place(along, y, from),
        out.clone().negate().transformDirection(obj.matrixWorld));
      crashRay.near = 0;
      crashRay.far = from + 0.04;
      var h = crashRay.intersectObject(body, true)[0];
      var ok = !!h && h.distance > from - 0.04;
      if (ok) {
        var m = h.object.material;
        var map = (Array.isArray(m) ? m[h.face.materialIndex] : m).map;
        /* Facades with painted windows are 128 px pictures; brick and siding
           repeat too, but are larger and bare. */
        if (map && map.wrapS === THREE.RepeatWrapping && map.image.width === 128) {
          var u = h.uv.x * map.repeat.x * 2, v = h.uv.y * map.repeat.y * 2;
          u = (u - Math.floor(u)) * 64;
          v = (v - Math.floor(v)) * 64;
          ok = u < 10.5 || u > 53.5 || v < 10.5 || v > 57.5;
        }
      }
      return (seen[key] = ok);
    }
    function clear(along, low, w, h) {
      var cols = Math.ceil(w / 0.1 - 0.01), rows = Math.ceil(h / 0.1 - 0.01);
      for (var a = 0; a <= cols; a++) {
        for (var b = 0; b <= rows; b++) {
          if (!solid(along + w * (a / cols - 0.5), low + h * b / rows)) return false;
        }
      }
      return true;
    }
    for (var s = 0; s < MARK_SIZES.length; s++) {
      var w = MARK_SIZES[s];
      for (var d = 0; d <= MARK_REACH; d += 0.05) {
        for (var side = 1; side >= (d ? -1 : 1); side -= 2) {
          for (var l = 0; l < MARK_LOWS.length; l++) {
            var low = MARK_LOWS[l];
            if (!clear(mid + side * d, low, w, w / 2)) continue;
            var p = place(mid + side * d, low + w / 4, 0.03);
            var n = out.transformDirection(obj.matrixWorld);
            return { x: p.x, y: p.y, z: p.z, nx: n.x, ny: n.y, nz: n.z, w: w };
          }
        }
      }
    }
    return null;
  }

  /* A later hit can land on the lip of an empty arch. The flat decal
     would span the gap even though the ray missed the detached wheel. */
  function nearMissingWheel(car, hit) {
    var list = car === root ? wheels : car.userData.wheels;
    if (!list || !lostPivots.length) return false;
    for (var i = 0; i < list.length; i++) {
      if (lostPivots.indexOf(list[i]) < 0) continue;
      var center = list[i].getWorldPosition(new THREE.Vector3());
      if (center.distanceTo(hit) <= WHEEL_DENT_RADIUS) return true;
    }
    return false;
  }

  /* Visual damage for one reported impact: dents on both cars, a
     masonry mark on a building, a panel loose or off the own car, a wheel
     off in a hard hit. Light bumps
     below the thresholds leave nothing. */
  function crashVisuals(impact, nx, nz, pen, cx, cz, veh, obj, rearSpeed) {
    if (!decalGeo && !partModels) return;
    damagePanels(nx, nz, impact, cx, cz);
    var seed = Math.round(Math.abs(cx * 31 + cz * 17 + impact * 13) * 100);
    if (impact >= DENT_IMPACT && dentMats.length) {
      var self = drivenRoot();
      var target = self === root ? exterior : self;
      if (target) {
        /* Normally offset the ray to miss the plate. With the bumper gone
           and hood up, only a narrow strip between the lamps remains. */
        var h = surfacePoint(cx - nx * 3 - nz * 0.5, 0.55, cz - nz * 3 + nx * 0.5, nx, nz, target);
        var nose = false;
        if (self === root && panels && (panels.hood.hangs || !panels.hood.pivot.visible)) {
          var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
          /* A glancing blow can hit the nose even when the wall normal
             points mostly sideways. Check the actual hit against the bumper. */
          nose = nx * sinH + nz * cosH >= Math.SQRT1_2 ||
            !!(h && exterior.worldToLocal(new THREE.Vector3(h.x, h.y, h.z)).z < -1.75);
          if (nose) h = surfacePoint(cx - sinH * 3, 0.63, cz - cosH * 3, sinH, cosH, target);
        }
        /* an open hole shows the damage: no dent on the seats or engine */
        if (h && h.object.name !== 'sedan-interior' && !nearMissingWheel(self, h)) {
          addDecal(dents, DENT_MAX, dentMats, h.panel || (self === root && bodyTilt ? bodyTilt : self),
            h.x + h.nx * 0.02, h.y, h.z + h.nz * 0.02, h.nx, h.ny, h.nz,
            nose ? 0.16 : 0.9, seed, 'crashDent');
        }
      }
      if (veh && veh.mesh && (rearSpeed == null || rearSpeed >= DENT_IMPACT)) {
        /* A rear contact follows the collision normal through the axle
           circle centre. The old half-metre plate offset missed corners. */
        var offset = rearSpeed == null ? 0.5 : 0;
        var ox = cx + nx * 3 - nz * offset, oz = cz + nz * 3 + nx * offset;
        var h2 = surfacePoint(ox, 0.55, oz, -nx, -nz, veh.mesh);
        var size = 0.9;
        if (h2 && rearSpeed != null && RC.traffic.dentRear) {
          var severity = clamp((rearSpeed - DENT_IMPACT) / 16, 0, 1);
          RC.traffic.dentRear(veh, h2, severity);
          h2 = surfacePoint(ox, 0.55, oz, -nx, -nz, veh.mesh);
          size = 0.35 + severity * 0.42;
        }
        if (h2 && !nearMissingWheel(veh.mesh, h2)) {
          var marks = veh.mesh.children.filter(function (o) { return o.name === 'crashDent'; });
          addDecal(marks, DENT_MAX, dentMats, veh.mesh,
            h2.x + h2.nx * 0.02, h2.y, h2.z + h2.nz * 0.02, h2.nx, h2.ny, h2.nz, size, seed + 1, 'crashDent');
        }
      }
    }
    if (impact >= MARK_IMPACT && impactMats.length && obj && obj.name &&
        (BUILDING_NAMES[obj.name] || obj.name === 'barn' || obj.name === 'silo') &&
        root && root.parent) {
      var h3 = wallSpot(obj, cx, cz, nx, nz);
      if (h3) {
        addDecal(wallMarks, MARK_MAX, [impactMats[obj.name === 'cash-and-carry' ? 1 : 0]], root.parent,
          h3.x, h3.y, h3.z, h3.nx, h3.ny, h3.nz, h3.w, seed, 'wallMark', h3.w / 2);
      }
    }
    var wheelImpact = rearSpeed == null ? impact : rearSpeed;
    if (wheelImpact >= DETACH_IMPACT) {
      detachWheel(cx - nx * CAR_RADIUS, cz - nz * CAR_RADIUS, nx, nz, wheelImpact, veh, rearSpeed != null);
    }
  }

  /* A repair in the garage: this car loses its dents and gets its wheels
     and panels back. Those on the ground and marks on walls stay. */
  function repairVisuals(car) {
    function ofCar(o) {
      while (o && o !== car) o = o.parent;
      return !!o;
    }
    car.children.slice().forEach(function (o) {
      if (o.name === 'crashDent') car.remove(o);
    });
    car.traverse(function (o) {
      if (!o.damageBase) return;
      o.geometry.dispose();
      o.geometry = o.damageBase;
      delete o.damageBase;
    });
    dents = dents.filter(function (d) {
      if (!ofCar(d)) return true;
      d.parent.remove(d);
      return false;
    });
    lostPivots = lostPivots.filter(function (w) {
      if (!ofCar(w)) return true;
      w.visible = true;
      return false;
    });
    if (car === root) closePanels();
  }

  function clearDamageVisuals() {
    var i;
    for (i = 0; i < dents.length; i++) if (dents[i].parent) dents[i].parent.remove(dents[i]);
    dents.length = 0;
    for (i = 0; i < wallMarks.length; i++) {
      if (wallMarks[i].parent) wallMarks[i].parent.remove(wallMarks[i]);
    }
    wallMarks.length = 0;
    for (i = 0; i < parts.length; i++) {
      if (parts[i].mesh.parent) parts[i].mesh.parent.remove(parts[i].mesh);
    }
    parts.length = 0;
    for (i = 0; i < lostPivots.length; i++) lostPivots[i].visible = true;
    lostPivots.length = 0;
    closePanels();
  }

  function init(scene) {
    if (RC.data && RC.data.tuning && RC.data.tuning.car) {
      tuning = RC.data.tuning.car;
      api.maxSpeed = tuning.maxSpeed;
    }
    state.pos = new THREE.Vector3();

    root = new THREE.Group();
    root.name = 'player-car';

    bodyTilt = new THREE.Group();
    root.add(bodyTilt);
    exterior = new THREE.Group();
    exterior.name = 'car-exterior';
    bodyTilt.add(exterior);
    if (RC.models && RC.models.sedan) {
      var sedan = RC.models.sedan({ headlightPool: true });
      exterior.add(sedan);
      sedanSize = sedan.userData.size;
      /* The beams ride their own rig under the scene, not under root.
         Cockpit view hides the bodywork, and player.js hides root while
         he drives a foreign car (its update enforces root.visible from
         the camera mode every frame) - either way the beams must keep
         lighting the road ahead of whatever car he drives. syncLights
         mirrors root's position and heading onto the rig. */
      lightsRig = new THREE.Group();
      lightsRig.name = 'player-car-lights';
      scene.add(lightsRig);
      (sedan.userData.headlightSpots || []).forEach(function (spot) {
        lightsRig.attach(spot);
        lightsRig.attach(spot.target);
        shapeLowBeam(spot);
      });
      if (sedan.userData.headlightPool) {
        lightsRig.attach(sedan.userData.headlightPool);
      }
      wheels = sedan.userData.wheels || [];
      /* Both lenses share a material. Keep the mesh because the packed
         sedan replaces its material when the paint texture arrives. */
      var tails = sedan.userData.taillights;
      tailLamp = tails && tails.length ? tails[0] : null;
      if (tailLamp) tailBase = tailLamp.material.emissiveIntensity;
      updateLights = sedan.userData.updateLights || null;
      if (updateLights) updateLights();
    } else if (window.console) {
      console.error('RC.car: RC.models.sedan is not loaded');
    }

    interior = buildInterior();
    root.add(interior);

    scene.add(root);
    api.mesh = root;
    sync();
    syncLights();
    captureWheelRest();
    skidInit(scene);
    buildDamageAssets();

    if (panels && wheelSpin) {
      exteriorWheel = RC.models.cockpit.wheel();
      exteriorWheel.position.set(-0.12, 0.07, -0.12);
      exteriorWheel.visible = false;
      exterior.add(exteriorWheel);
    }
  }

  function sync() {
    if (!root) return;
    root.position.copy(state.pos);
    root.rotation.y = state.heading;
  }

  /* The low beam of the driven car, painted in metres on the road: it
     widens and fades with the distance and has no edge. Nothing shines
     above the lamps, so the signal heads over the road stay dark and a
     dark lens never reads as lit. */
  var BEAM_ANGLE = 0.55;            /* rad, half its width */
  var BEAM_FADE = 34;               /* m over which it fades to a third */
  function shapeLowBeam(spot) {
    var h = spot.position.y, tan = Math.tan(BEAM_ANGLE);
    var W = 256, H = 512;
    var canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    var g = canvas.getContext('2d');
    var img = g.createImageData(W, H);
    for (var py = 0; py < H; py++) {
      var down = ((py + 0.5) / H * 2 - 1) * tan;
      var z = down > 0 ? h / down : Infinity;   /* where this row meets the road */
      for (var px = 0; px < W; px++) {
        var across = ((px + 0.5) / W * 2 - 1) * tan * z / (1.3 + 0.13 * z);
        var lit = down > 0 ?
          Math.exp(-z / BEAM_FADE - across * across) * Math.min(1, z / 7) : 0;
        var at = (py * W + px) * 4;
        img.data[at] = img.data[at + 1] = img.data[at + 2] = 255 * Math.pow(lit, 1 / 2.2);
        img.data[at + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    spot.map = new THREE.CanvasTexture(canvas);
    spot.map.colorSpace = THREE.SRGBColorSpace;
    spot.map.generateMipmaps = false;
    spot.map.minFilter = THREE.LinearFilter;
    spot.angle = BEAM_ANGLE;
    spot.distance = 130;
    /* Even all the way, and nothing past the distance: the picture alone
       fades the beam. The renderer keeps the limit only with a decay above
       zero; without it everything farther off would glow. */
    spot.decay = 0.01;
    spot.target.position.set(spot.position.x, h, spot.position.z - 18);
  }

  /* Mirror root's position and heading onto the lights rig, so the
     beams follow the driven car even while root itself is hidden
     (foreign car, chase view) or its bodywork is hidden (cockpit).
     The body suspension tilt is deliberately not mirrored: weight
     transfer lifts the nose under throttle and rolls the body in
     turns, and a tilting rig swings the cone's upper edge up into
     the signal heads. Real low beams keep a level cutoff, so the
     beams stay level with the chassis here.
     Rendered whenever root is rendered, and also while he drives a
     foreign car - on foot or parked, root's own visibility rules. */
  function syncLights() {
    if (!lightsRig || !root) return;
    lightsRig.position.copy(root.position);
    lightsRig.quaternion.copy(root.quaternion);
    var ps = RC.player && RC.player.state;
    var foreignDriven = !!(ps && ps.mode === 'driving' && ps.car &&
      ps.car.kind && ps.car.kind !== 'own');
    var drivenEntry = healthEntry(drivenRoot(), false);
    var drivenBurnt = drivenEntry && drivenEntry.state === 'burnt';
    /* Dark, not hidden: hiding it changes the number of lights, which
       rebuilds every shader and freezes the game. */
    var lit = root.visible || foreignDriven;
    lightsRig.children.forEach(function (o) {
      if (o.isLight) return;
      /* Targets follow the rig; the pool also needs night and an unburnt car. */
      o.visible = lit && (!o.userData.headlightPool ||
        (o.userData.night && !drivenBurnt));
    });
    if (drivenBurnt || !lit) healthLightsOff(lightsRig);   /* after updateLights lit them */
  }

  function reset(pos, heading) {
    /* Respawn (busted) and round starts (menu, intro, pause restart)
       reset health; a respawn also cleans the garage damage and its
       smoke so the car respawns clean. Enter, exit and park happen in
       the play state and never reset health. */
    var appSt = null;
    try {
      appSt = (RC.app && typeof RC.app.getState === 'function') ? RC.app.getState() : null;
    } catch (e) {}
    if (appSt === 'busted' || appSt === 'menu' || appSt === 'intro' || appSt === 'pause') {
      resetHealth(null);
      clearDamageVisuals();
      if (appSt === 'busted' && RC.garage && typeof RC.garage.resetDamage === 'function') {
        RC.garage.resetDamage();
      }
    }
    state.pos.copy(pos);
    lastOdoPos = state.pos.clone();   /* teleport: re-sync, no fake distance */
    state.heading = heading || 0;
    state.speed = 0;
    state.rpm = IDLE_RPM;
    state.gear = 1;
    state.steer = 0;
    state.throttle = 0;
    state.slip = 0;
    state.wheelSlip = 0;
    state.groundSpeed = 0;
    state.handbrake = false;
    state.contact = false;
    sideTurn = 0;
    wheelAngle = pressure = 0;
    latVel = 0;
    driveSlip = 0;
    powerDrift = 0;
    groundGrass = false;
    sliding = false;
    skidClear();
    lastCrashReport = -1;
    if (hornDown) {
      hornDown = false;
      if (RC.audio && typeof RC.audio.horn === 'function') RC.audio.horn(false);
    }
    terrainRoll = 0;
    terrainPitch = 0;
    applyTerrain(0, true);
    for (var i = 0; i < wheels.length; i++) {
      wheels[i].rotation.y = 0;
      if (wheels[i].userData.spin) wheels[i].userData.spin.rotation.x = 0;
    }
    if (wheelSpin) wheelSpin.rotation.z = 0;
    if (tailLamp) tailLamp.material.emissiveIntensity = tailBase;
    if (updateLights) updateLights();
    if (gaugeUpdate) gaugeUpdate(state.speed, state.rpm, state.odometer);
    sync();
    syncLights();
    updateShadow();
  }

  function setCockpitView(on) {
    cockpit = !!on;
    if (exterior) exterior.visible = !cockpit;
    if (interior) interior.visible = cockpit;
  }

  /* ---- car health: damage accumulates, fire at zero, then explosion ----
   * One registry keyed by the car's root Object3D, so own, parked,
   * standing, roadblock and traffic cars all share one rule. Damage
   * comes from gunshot hits (weapons.js calls damage) and from hard
   * collisions (the crash report below). At zero health the car catches
   * fire through RC.carFirefx, burns BURN_TIME seconds, then explodes:
   * a burst plus a sound, and a burnt-out wreck that stays where it
   * stood. Traffic wrecks stay solid until the player is far away. The driver
   * rule: no driver visuals exist, and if his own car would explode
   * while he is inside, he is forced out beside it first (the exit is
   * refused only while the car still moves, and it is stopped here). */
  var healthEntries = [];   /* { root, health, state, burnT, fire, burnt, vehicle } */

  function drivenRoot() {
    var ps = RC.player && RC.player.state;
    if (ps && ps.car && ps.car.mesh) return ps.car.mesh;
    return root;
  }

  function healthEntry(root, create) {
    for (var i = 0; i < healthEntries.length; i++) {
      if (healthEntries[i].root === root) return healthEntries[i];
    }
    if (!create || !root) return null;
    var e = { root: root, health: HEALTH_MAX, state: 'ok', burnT: 0,
              fire: null, burnt: null, vehicle: null };
    var vs = (RC.traffic && RC.traffic.vehicles) || [];
    for (var j = 0; j < vs.length; j++) {
      if (vs[j] && vs[j].mesh === root) { e.vehicle = vs[j]; break; }
    }
    healthEntries.push(e);
    return e;
  }

  function healthOf(root) {
    var e = healthEntry(root, false);
    return e ? e.health : HEALTH_MAX;
  }

  function healthScene() {
    return (RC.core && RC.core.scene) || null;
  }

  function healthDistance(root) {
    var ps = RC.player && RC.player.state;
    var p = ps && ps.mode === 'foot' && ps.pos ? ps.pos : state.pos;
    if (!p || !root) return 0;
    var x = root.position ? root.position.x : 0;
    var z = root.position ? root.position.z : 0;
    if (typeof root.getWorldPosition === 'function') {
      var wp = root.getWorldPosition(new THREE.Vector3());
      x = wp.x;
      z = wp.z;
    }
    var dx = x - p.x, dz = z - p.z;
    return Math.sqrt(dx * dx + dz * dz);
  }

  function healthLightsOff(target) {
    if (!target || typeof target.traverse !== 'function') return;
    target.traverse(function (o) {
      /* dark, not hidden: a changed number of lights rebuilds every
         shader and freezes the game for over a second (see sedan.js) */
      if (o.isLight) o.intensity = 0;
      if (!o.isMesh || !o.material) return;
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      for (var i = 0; i < mats.length; i++) {
        if (mats[i] && mats[i].emissive) mats[i].emissiveIntensity = 0;
      }
    });
  }

  function startBurn(e) {
    e.state = 'burning';
    e.burnT = BURN_TIME;
    if (e.vehicle) e.vehicle.burning = true;
    var fx = window.RC && RC.carFirefx;
    var scene = healthScene();
    if (fx && typeof fx.ignite === 'function' && scene) {
      e.fire = fx.ignite(e.root, { size: 2 });
      if (e.fire && e.fire.group) scene.add(e.fire.group);
      else e.fire = null;
    }
  }

  function damageHealth(root, amount) {
    if (!(amount > 0) || !root) return;
    var e = healthEntry(root, true);
    if (!e || e.state !== 'ok') return;   /* burning and burnt cars take no more */
    e.health = Math.max(0, e.health - amount);
    if (e.health <= 0) startBurn(e);
  }

  function playerBlastHook(distance) {
    /* Player response stays separate from area damage so its rule can
       change here alone; the harm itself lives in weapons.js. */
    if (RC.weapons && typeof RC.weapons.playerBlastHarm === 'function') {
      RC.weapons.playerBlastHarm(distance);
    }
  }

  function applyBlast(source) {
    var at = source && typeof source.getWorldPosition === 'function' ?
      source.getWorldPosition(new THREE.Vector3()) : source && source.position;
    if (!at) return;
    var x = at.x, z = at.z;
    var targets = [];
    function add(target) {
      if (target && target !== source && targets.indexOf(target) < 0) {
        targets.push(target);
      }
    }
    /* The registry covers cars already damaged; weapon tagging adds the
       untouched parked, standing, roadblock and traffic roots. */
    for (var i = 0; i < healthEntries.length; i++) add(healthEntries[i].root);
    var scene = healthScene();
    if (scene) {
      scene.traverse(function (o) {
        if (o.userData && o.userData.weaponTarget === 'car') add(o);
      });
    }
    for (var j = 0; j < targets.length; j++) {
      var target = targets[j];
      if (!target.parent) continue;
      var p = typeof target.getWorldPosition === 'function' ?
        target.getWorldPosition(new THREE.Vector3()) : target.position;
      if (!p) continue;
      var dx = p.x - x, dz = p.z - z;
      var distance = Math.sqrt(dx * dx + dz * dz);
      if (distance < BLAST_RADIUS) {
        damageHealth(target, BLAST_DAMAGE * (1 - distance / BLAST_RADIUS));
      }
    }
    if (RC.pedestrians && typeof RC.pedestrians.blast === 'function') {
      RC.pedestrians.blast(x, z, BLAST_RADIUS);
    }
    playerBlastHook(healthDistance(source));
  }

  function explodeEntry(e) {
    var fx = window.RC && RC.carFirefx;
    var scene = healthScene();
    if (e.fire && fx && typeof fx.remove === 'function') { fx.remove(e.fire); e.fire = null; }
    /* The driver's view of every car shows this car's interior: keep it
       out of the charring, or the next car he takes is black inside. */
    var keepInside = e.root === root && interior;
    if (keepInside) root.remove(interior);
    if (fx && typeof fx.explode === 'function' && scene) {
      var burst = fx.explode(e.root);
      if (burst && burst.group) scene.add(burst.group);
    }
    if (RC.audio && typeof RC.audio.explosion === 'function') {
      RC.audio.explosion(healthDistance(e.root));
    }
    e.state = 'burnt';
    if (e.vehicle) {
      /* retire the AI but keep its mesh as a solid wreck */
      if (RC.traffic && typeof RC.traffic.removeVehicle === 'function') {
        RC.traffic.removeVehicle(e.vehicle, true);
      }
      e.vehicle = null;
    }
    if (fx && typeof fx.burnt === 'function' && scene) {
      e.burnt = fx.burnt(e.root);
      if (e.burnt && e.burnt.group) scene.add(e.burnt.group);
      else e.burnt = null;
    }
    healthLightsOff(e.root);
    if (keepInside) root.add(interior);
    if (e.root === root && lightsRig) {
      healthLightsOff(lightsRig);
    }
    applyBlast(e.root);
  }

  function updateHealth(dt) {
    var ps = RC.player && RC.player.state;
    var driven = drivenRoot();
    var fx = window.RC && RC.carFirefx;
    for (var i = healthEntries.length - 1; i >= 0; i--) {
      var e = healthEntries[i];
      if (e.root !== root && !e.root.parent) {
        /* a removed mesh must not boom or leave its effect behind */
        if (e.fire && fx && typeof fx.remove === 'function') fx.remove(e.fire);
        if (e.burnt && fx && typeof fx.remove === 'function') fx.remove(e.burnt);
        healthEntries.splice(i, 1);
        continue;
      }
      if (e.state === 'burning') {
        e.burnT -= dt;
        if (e.burnT > 0) continue;
        if (e.root === driven && ps && ps.mode === 'driving') {
          /* occupied: stop the car and force him out before the boom */
          state.speed = 0;
          var out = true;
          if (RC.player && typeof RC.player.exit === 'function') {
            try { out = RC.player.exit(); } catch (err) { out = false; }
          }
          if (out === false) { e.burnT = 0.5; continue; }
        }
        explodeEntry(e);
      }
    }
  }

  function resetHealth(onlyRoot) {
    var fx = window.RC && RC.carFirefx;
    if (!onlyRoot && fx && typeof fx.clear === 'function') fx.clear();
    if (onlyRoot) repairVisuals(onlyRoot);
    for (var i = healthEntries.length - 1; i >= 0; i--) {
      var e = healthEntries[i];
      if (onlyRoot && e.root !== onlyRoot) continue;
      if (e.fire && fx && typeof fx.remove === 'function') fx.remove(e.fire);
      if (e.burnt && fx && typeof fx.remove === 'function') fx.remove(e.burnt);
      e.fire = null;
      e.burnt = null;
      e.health = HEALTH_MAX;
      e.state = 'ok';
      e.burnT = 0;
      if (e.vehicle) e.vehicle.burning = false;
      if (!onlyRoot && e.root !== root && !e.root.parent) healthEntries.splice(i, 1);
      if (onlyRoot) return;
    }
  }

  function update(dt, input) {
    if (!root || !state.pos) return;
    var steer = clamp(input.steer || 0, -1, 1);
    var throttle = input.throttle ? 1 : 0;
    var brake = input.brake ? 1 : 0;
    state.steer = steer;
    state.throttle = throttle;
    state.contact = false;

    /* Controls core.js input.state() does not produce are polled from
       the raw key map, and only while actually driving: in end-of-round
       states the car must not honk or take a handbrake. */
    var appState = (RC.app && typeof RC.app.getState === 'function') ? RC.app.getState() : 'play';
    var driving = appState === 'play';
    var handbrake = driving && keyDown('handbrake');
    state.handbrake = handbrake;
    var hornNow = driving && keyDown('horn');
    if (hornNow !== hornDown) {
      hornDown = hornNow;
      if (RC.audio && typeof RC.audio.horn === 'function') RC.audio.horn(hornDown);
    }

    var v = state.speed;

    var grip = physics.grip;
    var mu = grip.asphaltDry, grass = false;
    if (RC.world && RC.world.nearestRoad) {
      var near = RC.world.nearestRoad(state.pos);
      var widths = RC.roads && RC.roads.widths;
      var half = near && widths && widths[near.class] ? widths[near.class] / 2 : RC.world.halfWidth;
      if (near && near.dist > half) {
        var pavement = near.class === 'street' || near.class === 'arterial';
        if (onForecourt(state.pos)) mu = grip.concrete;
        else if (near.dist <= half + (pavement ? 3 : 0.6)) mu = pavement ? grip.concrete : grip.gravel;
        else { mu = grip.grass; grass = true; }
      }
    }
    groundGrass = grass;

    var car = physics.vehicle, loads = physics.weightTransfer, brakes = physics.brakes;
    /* Garage tiers and the motorbike change the shared tuning in place.
       Keep their relative gains over the stock sedan at each speed. */
    var low = tuning.steerLowSpeed / DEFAULTS.steerLowSpeed;
    var high = tuning.steerHighSpeed / DEFAULTS.steerHighSpeed;
    var handling = low + (high - low) * clamp(Math.abs(v) / tuning.maxSpeed, 0, 1);
    mu *= handling;
    var front = loads.staticFrontLoadN / car.massKg;
    var rear = loads.staticRearLoadN / car.massKg;
    var transfer = loads.loadTransferNPerMps2 / car.massKg;
    var bias = brakes.frontBias;
    var drive = 0, stop = 0;
    var braking = brake && (v > 0 || throttle);
    pressure = braking ? Math.min(1, pressure + dt / brakes.applyLagS) : 0;
    var spinTarget = 0;
    if (throttle && !braking && !handbrake && v >= 0) {
      var launch = 1 - clamp(v / LAUNCH_SLIP_SPEED, 0, 1);
      var loose = clamp((grip.asphaltDry - mu) / 0.35, 0, 1) *
        (1 - clamp(v / LOOSE_SLIP_SPEED, 0, 1));
      spinTarget = Math.min(1.1, LAUNCH_SLIP_MAX * launch + 0.55 * loose);
    }
    driveSlip += (spinTarget - driveSlip) *
      (1 - Math.exp(-(spinTarget > driveSlip ? 8 : 6) * dt));
    if (braking) {
      /* Solve bias * decel <= mu * (front + transfer * decel)
         and the corresponding rear constraint before applying force. */
      /* ABS leaves some steering authority during a hard stop. */
      var brakingMu = mu * (1 - 0.1 * Math.abs(steer));
      var maxBrake = brakes.maxDecelMps2 * tuning.brakeDecel / DEFAULTS.brakeDecel;
      stop = Math.min(maxBrake * interpolate(brakes.pedalCurve, pressure),
        brakingMu * front / (bias - brakingMu * transfer),
        brakingMu * rear / (1 - bias + brakingMu * transfer));
    } else if (throttle) {
      drive = Math.min(interpolate(tuning.accelCurve, v), mu * front / (1 + mu * transfer));
    } else if (brake) {
      drive = -tuning.accelCurve[0][1] * REVERSE_ACCEL_FACTOR;
    }
    if (handbrake && !braking) {
      drive = 0;
      bias = 0;
      /* Locked tyres rub opposite the slide. Resolve the longitudinal
         part first, leaving the rest of the rear friction circle for
         lateral drag. Braking in reverse loads the rear axle. */
      var along = v / (Math.sqrt(v * v + latVel * latVel) || 1);
      stop = HANDBRAKE_STOP * mu * rear * Math.abs(along) / (1 + mu * along * transfer);
    }
    if (drive > 0) drive *= 1 - 0.12 * driveSlip;
    var direction = Math.sign(v);
    var accel = drive - direction * stop;
    var shift = accel * transfer;
    var frontGrip = lateralGrip(mu * (front - shift), drive - direction * stop * bias);
    var rearGrip = lateralGrip(mu * (rear + shift), stop * (1 - bias));
    var powerSpeed = clamp((Math.abs(v) - 11) / 4, 0, 1) *
      (1 - clamp((Math.abs(v) - 20) / 6, 0, 1));
    var powerSteer = clamp((Math.abs(steer) - 0.65) / 0.35, 0, 1);
    /* Once the rear is already sliding, throttle alone keeps it loose,
       so countersteering below the steer gate does not snap grip back. */
    var powerSlide = clamp((Math.abs(latVel) - 1.5) / 2, 0, 1);
    powerDrift = throttle && !braking && !handbrake ?
      powerSpeed * Math.max(powerSteer, powerSlide) : 0;
    if (handbrake) rearGrip *= 0.32;
    else rearGrip *= 1 - 0.35 * powerDrift;
    var share = car.staticFrontShare;
    var corner = Math.min(frontGrip / share, rearGrip / (1 - share));

    v += drive * dt;
    var drag = throttle || brake || handbrake ? 0 : ROLL_RESIST + DRAG_QUAD * v * v;
    if (grass) {
      var resistance = v < 0 ? -v / MAX_REVERSE : 1;
      drag += OFFROAD_DRAG_BASE * resistance + OFFROAD_DRAG_SLOPE * Math.abs(v);
    }
    v = Math.sign(v) * Math.max(0, Math.abs(v) - (stop + drag) * dt);
    v = clamp(v, -MAX_REVERSE, tuning.maxSpeed);

    var absV = Math.abs(v), rack = physics.steering;
    var target = steer * Math.min(rack.maxAngleDeg, handling * interpolate(rack.angleBySpeed, absV));
    var step = rack.maxRateDegPerSec * handling * dt;
    wheelAngle += clamp(target - wheelAngle, -step, step);
    var steerVis = wheelAngle * DEG;
    var rate = -v * Math.tan(steerVis) / car.wheelbaseM;
    /* A locked rear cannot balance the front axle's turning moment.
       Allow yaw ahead of the velocity vector until rear grip returns. */
    var maxRate = corner / Math.max(absV, 0.1);
    var yawRate = handbrake ? rate * HANDBRAKE_YAW :
      clamp(rate, -maxRate, maxRate) * (1 + POWER_YAW_GAIN * powerDrift);
    var yaw = yawRate * dt;

    /* Rotate velocity into the new body axes. At zero yaw this keeps
       a stopped car exactly at rest even with residual lateral slip. */
    var c = Math.cos(yaw), sn = Math.sin(yaw);
    var vLong = v * c - latVel * sn;
    var vLat = latVel * c + v * sn;
    state.heading += yaw;
    var sinH = Math.sin(state.heading), cosH = Math.cos(state.heading);
    sliding = handbrake || powerDrift > 0.12 || (sliding && Math.abs(vLat) > SLIDE_END);
    var available = frontGrip + rearGrip;
    var damping = sliding ? 1 : 1 - Math.exp(-GRIP_LATERAL * dt);
    latVel = vLat - clamp(vLat * damping, -available * dt, available * dt);
    v = clamp(vLong, -MAX_REVERSE, tuning.maxSpeed);
    state.speed = v;

    /* Integrate along the model's forward vector (-sin h, -cos h) plus
       the lateral slide (right vector is (cos h, -sin h)), in substeps
       of at most SUBSTEP_MAX_DIST. One long step can carry a collision
       circle past a thin footprint (a fence is 0.18 m thick): at the
       0.05 s frame clamp a fast car moves metres per frame, the circle
       lands beyond the fence's mid plane, and the push-out ejects it
       out the FAR side - through the fence. A substep under CAR_RADIUS
       cannot jump the catch window of any footprint. Each substep
       re-tests the impacts and adopts the speed they leave, so a car
       stopped by a wall stays stopped for the rest of the frame. At
       60 fps in normal driving this is one step, as before. */
    if (!obstacles) buildObstacles();
    collectBlockade();
    var frameDist = Math.sqrt(v * v + latVel * latVel) * dt;
    var steps = Math.max(1, Math.ceil(frameDist / SUBSTEP_MAX_DIST));
    var sdt = dt / steps;
    for (var s = 0; s < steps; s++) {
      state.pos.x += (-sinH * v + cosH * latVel) * sdt;
      state.pos.z += (-cosH * v - sinH * latVel) * sdt;
      if (obstacles) {
        resolveImpacts();
        v = state.speed;
      }
    }
    easeKnocks(dt);
    if (sideTurn) {
      var bend = clamp(sideTurn, -SIDE_TURN_RATE * dt, SIDE_TURN_RATE * dt);
      state.heading += bend;
      sideTurn -= bend;
    }

    /* ride at the ground below: body plane through the wheel samples,
       per-wheel residuals, flat contact shadow */
    applyTerrain(dt, false);

    /* speed over the ground, slide included — the skid audio reads this;
       forward speed alone collapses once the car is sideways */
    state.groundSpeed = Math.sqrt(state.speed * state.speed + latVel * latVel);
    state.wheelSlip = driveSlip;
    var lateralSlip = Math.abs(latVel) / Math.max(Math.abs(state.speed), SLIP_V_FLOOR);
    state.slip = Math.min(SLIP_MAX, Math.max(lateralSlip, driveSlip));
    absV = Math.abs(state.speed);

    /* automatic gearbox with hysteresis */
    var gears = tuning.gears;
    var gear = state.gear;
    while (gear < gears.length && absV > gears[gear - 1].upAt) gear++;
    while (gear > 1 && absV < gears[gear - 2].upAt - 2) gear--;
    state.gear = gear;

    var ratio = gears[gear - 1].ratio;
    var rpmSpeed = absV + driveSlip * SLIP_REF_SPEED;
    state.rpm = clamp(IDLE_RPM + rpmSpeed * ratio * 140, IDLE_RPM, REDLINE_RPM);

    /* session odometer: distance actually moved this frame (pos delta,
       so impact pushes count); reset re-syncs the reference so
       teleports add no fake distance */
    if (lastOdoPos) {
      var odx = state.pos.x - lastOdoPos.x;
      var odz = state.pos.z - lastOdoPos.z;
      state.odometer += Math.sqrt(odx * odx + odz * odz);
      lastOdoPos.copy(state.pos);
    } else {
      lastOdoPos = state.pos.clone();
    }

    sync();

    /* visuals */
    for (var i = 0; i < wheels.length; i++) {
      var w = wheels[i];
      if (w.userData.steerable) w.rotation.y = -steerVis;
      if (w.userData.spin) {
        var r = w.userData.radius || 0.33;
        var axle = w.userData.axle;
        var wheelV = handbrake && axle === 'rear' ? 0 :
          axle === 'front' ? v + driveSlip * SLIP_REF_SPEED : v;
        w.userData.spin.rotation.x -= wheelV * dt / r;
      }
    }
    /* A taken car (stolen parked or jacked traffic) keeps its own mesh,
       so his own sedan's loop above never touches its wheels. Drive them
       here with the same pattern: spin with speed, front pivots steer
       with the input and recenter on straights. Wheel builds differ —
       the own sedan carries steerable pivots with spin child nodes,
       the vehicles factory pivots carry a front flag and spin directly
       — so handle both. A pivot that takes both steer and spin composes
       them in YXZ, the order traffic uses; the switch keeps the pose a
       jacked car froze mid-spin. Radius falls back to 0.33 like the own
       sedan's loop (the theft swap measures the parked build's). */
    var taken = RC.player && RC.player.state && RC.player.state.car;
    if (taken && taken.kind !== 'own' && taken.mesh) {
      var tWheels = (taken.mesh.userData && taken.mesh.userData.wheels) || [];
      for (var ti = 0; ti < tWheels.length; ti++) {
        var tw = tWheels[ti];
        if (!tw) continue;
        var tFront = !!(tw.userData && (tw.userData.steerable || tw.userData.front));
        if (tFront) {
          if (tw.rotation.order !== 'YXZ') {
            var tq = tw.quaternion.clone();
            tw.rotation.order = 'YXZ';
            tw.quaternion.copy(tq);
          }
          tw.rotation.y = -steerVis;
        }
        var tNode = (tw.userData && tw.userData.spin) || tw;
        var tR = (tw.userData && tw.userData.radius) || 0.33;
        var tAxle = tw.userData && tw.userData.axle;
        var tV = handbrake && (tAxle === 'rear' || (!tAxle && !tFront)) ? 0 :
          tFront ? v + driveSlip * SLIP_REF_SPEED : v;
        tNode.rotation.x -= tV * dt / tR;
      }
    }
    /* The spin group's +Z axis points at the driver, so a positive
       rotation.z turns the wheel counterclockwise from the seat (top
       towards the left). Left steer gives a negative steerVis, hence
       the minus sign; the road wheels above use -steerVis in Y. */
    if (wheelSpin) wheelSpin.rotation.z = -steerVis * rack.ratio;
    if (exteriorWheel) {
      exteriorWheel.visible = !panels.doorLeft.pivot.visible || !panels.doorRight.pivot.visible;
      exteriorWheel.userData.wheel.rotation.z = wheelSpin.rotation.z;
    }
    /* The brake control doubles as reverse once stopped. */
    if (tailLamp) tailLamp.material.emissiveIntensity = braking ? tailBase * 3 : tailBase;
    if (updateLights) updateLights();
    if (gaugeUpdate) gaugeUpdate(state.speed, state.rpm, state.odometer);
    syncLights();
    skidUpdate(dt, driving);
    updateParts(dt);
    updatePanels(dt);
    updateHealth(dt);
    if (window.RC && RC.carFirefx && typeof RC.carFirefx.update === 'function') {
      RC.carFirefx.update(dt);
    }
  }

  var api = {
    init: init,
    reset: reset,
    update: update,
    health: {
      max: HEALTH_MAX,
      of: healthOf,
      damage: damageHealth,
      reset: resetHealth,
      state: function (root) {
        var e = healthEntry(root, false);
        return e ? e.state : 'ok';
      }
    },
    /* The exposed seat follows the sprung body, including pitch and roll. */
    exposedCabin: function () {
      return panels && exterior.visible && root.visible &&
        (!panels.doorLeft.pivot.visible || !panels.doorRight.pivot.visible) ? exterior : null;
    },
    setCockpitView: setCockpitView,
    /* a walker run down: the felt half of the hit (pedestrians.js) */
    personImpact: personImpact,
    /* parked cars can stand somewhere else after a round reset:
       collect the solid things again on the next update */
    refreshObstacles: function () { obstacles = null; },
    addDynamicStatic: addDynamicStatic,
    removeDynamicStatic: removeDynamicStatic,
    groundHeight: groundHeight,
    state: state,
    mesh: null,
    maxSpeed: DEFAULTS.maxSpeed
  };
  return api;
})();
