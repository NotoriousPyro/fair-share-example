/* Block Golf — the 9 course holes (part: course + holes).
 *
 * Classic script, window.BG namespace, no modules, no build step.
 * Load order: after js/course.js (BG.course reads BG.holes at call time).
 *
 * Every hole lives on a 16x16 field: x and z within [-8, 8], ground top y=0,
 * ball radius 0.35, cup radius 0.6. Easiest first; every hole has a tee-to-cup
 * path around or over its obstacles (verified with a grid search in the
 * standalone scratch check).
 *
 * Assumptions about the BG.blocks palette (js/blocks.js arrives with the
 * foundation part; check these against it at the join). Collider conventions
 * follow js/physics.js (branch t-35-physics-ball), which fixes them for the
 * whole game:
 *   1. Every factory builds its block at the origin, sitting on the ground
 *      plane (a wall placed at y=0 stands on the ground, grass top is y=0),
 *      with collider and zone positions relative to that origin.
 *   2. place() below moves a block into world space: it sets mesh.position
 *      and adds the same offset to every collider and zone position.
 *   3. Collider pos.y is the BASE (bottom) of the collider (physics.js):
 *      a wall factory returns pos.y=0, a bridge deck pos.y=0 with
 *      size.h = deck height.
 *   4. mover(w, h, d, path, speed) takes ABSOLUTE world waypoints and its
 *      collider update(t) moves mesh and collider together along the path
 *      (setting collider.vel for the physics push), so addMover() does not
 *      translate mover colliders; the mesh starts at the first waypoint.
 *   5. windmill(radius, speed) is placed like a static block (assumption 2);
 *      its blade colliders' update(t) is assumed to keep mesh and collider
 *      together relative to the placed position, per the contract wording
 *      "moves mesh + collider together", with the blades sweeping at ball
 *      height so they actually block the ball.
 *   6. ramp(w, d, h, rotY) rises toward local +z (physics.js: "local +z is
 *      uphill"), so a ball rolling toward -z goes UP a ramp with rotY=PI
 *      and DOWN one with rotY=0. Bridge decks are 0.25 high: physics.js
 *      only mounts surfaces within STEP_UP (0.3) of the ball's bottom, and
 *      water only flags a ball whose bottom is at ground level (<= 0.05),
 *      so a 0.25 deck is mountable from the grass and keeps the ball dry.
 * The placement code is isolated in the helpers below so any correction at
 * the join touches one small function, not the hole layouts.
 */
window.BG = window.BG || {};
(function () {
  'use strict';

  var FIELD = 8;      // holes live within x,z in [-FIELD, FIELD]
  var CUP = 0.6;      // hole cup radius (plan: ~0.6)

  // ---------------------------------------------------------------- helpers

  function makeGroup() {
    if (typeof THREE !== 'undefined' && THREE.Group) return new THREE.Group();
    // Fallback for headless checks without three.js: a minimal group object.
    return {
      children: [],
      add: function (m) { if (m) this.children.push(m); },
      remove: function (m) {
        var i = this.children.indexOf(m);
        if (i >= 0) this.children.splice(i, 1);
      }
    };
  }

  function setPos(obj, x, y, z) {
    if (!obj) return;
    if (!obj.position) obj.position = { x: 0, y: 0, z: 0 };
    if (typeof obj.position.set === 'function') obj.position.set(x, y, z);
    else { obj.position.x = x; obj.position.y = y; obj.position.z = z; }
  }

  // Assumptions 1+2: factory block built at origin -> world (x, z[, y]).
  function place(block, x, z, y) {
    y = y || 0;
    setPos(block.mesh, x, y, z);
    (block.colliders || []).forEach(function (c) {
      if (c.pos) { c.pos.x += x; c.pos.y += y; c.pos.z += z; }
    });
    (block.zones || []).forEach(function (zn) {
      if (zn.pos) { zn.pos.x += x; zn.pos.y += y; zn.pos.z += z; }
    });
    return block;
  }

  function HoleBuilder() {
    this.group = makeGroup();
    this.colliders = [];
    this.zones = [];
  }

  HoleBuilder.prototype.add = function (block, x, z, y) {
    place(block, x, z, y);
    this.group.add(block.mesh);
    var i;
    for (i = 0; i < (block.colliders || []).length; i++) this.colliders.push(block.colliders[i]);
    for (i = 0; i < (block.zones || []).length; i++) this.zones.push(block.zones[i]);
    return block;
  };

  // Assumption 3: mover path is absolute world waypoints; the factory's
  // update(t) positions mesh and collider, so only the mesh start is set here.
  HoleBuilder.prototype.addMover = function (block, path) {
    if (path && path.length) setPos(block.mesh, path[0].x, 0, path[0].z);
    this.group.add(block.mesh);
    var i;
    for (i = 0; i < (block.colliders || []).length; i++) this.colliders.push(block.colliders[i]);
    for (i = 0; i < (block.zones || []).length; i++) this.zones.push(block.zones[i]);
    return block;
  };

  HoleBuilder.prototype.finish = function (extra) {
    var out = {
      group: this.group,
      colliders: this.colliders,
      zones: this.zones,
      tee: extra.tee,
      hole: extra.hole,
      powerupSpots: extra.powerupSpots || []
    };
    if (extra.update) out.update = extra.update;
    return out;
  };

  function base(b, BG) {
    b.add(BG.blocks.grass(2 * FIELD, 2 * FIELD), 0, 0);
    // Out-of-bounds penalty zone (physics.js 'bounds'): the grass field edge.
    b.zones.push({ type: 'bounds', minX: -FIELD, maxX: FIELD, minZ: -FIELD, maxZ: FIELD });
  }

  function teeAndCup(b, BG, tee, hole) {
    b.add(BG.blocks.teeMarker(), tee.x, tee.z);
    b.add(BG.blocks.holeCup(hole.radius || CUP), hole.x, hole.z);
  }

  // ------------------------------------------------------------- the holes

  var holes = [
    {
      id: 'hole-1',
      name: 'First Putt',
      par: 2,
      difficulty: 1,
      // Straight dogleg: one wall bends the direct line; wide ways around.
      build: function (BG) {
        var b = new HoleBuilder();
        base(b, BG);
        b.add(BG.blocks.wall(1, 1, 7), -1, 1.5);          // x -1.5..-0.5, z -2..5
        var tee = { x: -5, z: 6 };
        var hole = { x: 5, z: -6, radius: CUP };
        teeAndCup(b, BG, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: -5, z: 0 }]
        });
      }
    },
    {
      id: 'hole-2',
      name: 'Windmill',
      par: 3,
      difficulty: 2,
      // A turning windmill in a funnel; time the blades or take a side channel.
      build: function (BG) {
        var b = new HoleBuilder();
        base(b, BG);
        b.add(BG.blocks.windmill(2.2, 1), 0, 0);
        b.add(BG.blocks.wall(3, 1, 1), -6, 0);            // x -7.5..-4.5, z -0.5..0.5
        b.add(BG.blocks.wall(3, 1, 1), 6, 0);             // x 4.5..7.5, z -0.5..0.5
        var tee = { x: 0, z: 6.5 };
        var hole = { x: 0, z: -6.5, radius: CUP };
        teeAndCup(b, BG, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: 3.3, z: 3 }, { x: -3.3, z: -3 }]
        });
      }
    },
    {
      id: 'hole-3',
      name: 'Bridge over Water',
      par: 3,
      difficulty: 2,
      // A water strip across the middle; cross on the bridge or go around.
      build: function (BG) {
        var b = new HoleBuilder();
        base(b, BG);
        b.add(BG.blocks.water(5, 10), 0, 0);              // x -2.5..2.5, z -5..5
        b.add(BG.blocks.bridge(6, 3, 0.25), 0, 0);        // spans the strip, z -1.5..1.5
        var tee = { x: -6, z: 0 };
        var hole = { x: 6, z: 0, radius: CUP };
        teeAndCup(b, BG, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: -4, z: 2.5 }, { x: 4, z: -2.5 }]
        });
      }
    },
    {
      id: 'hole-4',
      name: 'Sliding Blocks',
      par: 3,
      difficulty: 3,
      // Two blocks slide across a narrow walled corridor; time your run past them.
      build: function (BG) {
        var b = new HoleBuilder();
        base(b, BG);
        b.add(BG.blocks.wall(1, 1, 8), -3, 0);            // x -3.5..-2.5, z -4..4
        b.add(BG.blocks.wall(1, 1, 8), 3, 0);             // x 2.5..3.5, z -4..4
        // 5-wide corridor, 3-wide sliders: at the path ends a ~1.8-wide gap
        // opens on one side, mid-path the gaps shrink to ~1 — dodge or time it.
        var pathA = [{ x: -0.8, z: 1.5 }, { x: 0.8, z: 1.5 }];
        var pathB = [{ x: 0.8, z: -1.5 }, { x: -0.8, z: -1.5 }];
        b.addMover(BG.blocks.mover(3, 1, 1, pathA, 1), pathA);
        b.addMover(BG.blocks.mover(3, 1, 1, pathB, 1.4), pathB);
        var tee = { x: 0, z: 6.5 };
        var hole = { x: 0, z: -6.5, radius: CUP };
        teeAndCup(b, BG, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: -2, z: 4.5 }, { x: 2, z: -4.5 }]
        });
      }
    },
    {
      id: 'hole-5',
      name: 'Ramp Jump',
      par: 3,
      difficulty: 3,
      // A wall across the field: jump it on the ramps or roll around the right.
      build: function (BG) {
        var b = new HoleBuilder();
        base(b, BG);
        b.add(BG.blocks.wall(11, 1.2, 1), -2.5, 0);       // x -8..3, z -0.5..0.5
        // Ramps rise toward local +z (physics.js); the ball travels toward -z,
        // so the up-ramp has rotY=PI (rises toward -z) and the down-ramp rotY=0.
        b.add(BG.blocks.ramp(3, 3, 1.2, Math.PI), 0, 1.9); // up-ramp, z 0.4..3.4
        b.add(BG.blocks.ramp(3, 3, 1.2, 0), 0, -1.9);      // down-ramp, z -3.4..-0.4
        var tee = { x: 0, z: 6.5 };
        var hole = { x: 0, z: -6.5, radius: CUP };
        teeAndCup(b, BG, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: 5.5, z: 3 }, { x: -5, z: -3 }]
        });
      }
    },
    {
      id: 'hole-6',
      name: 'Water Island',
      par: 4,
      difficulty: 3,
      // The cup sits on an island in a water moat; two bridges lead in.
      build: function (BG) {
        var b = new HoleBuilder();
        base(b, BG);
        b.add(BG.blocks.water(11, 2), 0, 4.5);            // near moat, z 3.5..5.5
        b.add(BG.blocks.water(11, 2), 0, -4.5);           // far moat, z -5.5..-3.5
        b.add(BG.blocks.water(2, 7), -4.5, 0);            // left moat, x -5.5..-3.5
        b.add(BG.blocks.water(2, 7), 4.5, 0);             // right moat, x 3.5..5.5
        b.add(BG.blocks.bridge(3, 3, 0.25), 0, 4.5);       // tee-side bridge into the island
        b.add(BG.blocks.bridge(3, 3, 0.25), 4.5, 0);       // east bridge into the island
        var tee = { x: 0, z: 7 };
        var hole = { x: 0, z: 0, radius: CUP };
        teeAndCup(b, BG, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: -2.5, z: 6.5 }, { x: 2, z: -2 }]
        });
      }
    },
    {
      id: 'hole-7',
      name: 'Windmill Alley',
      par: 4,
      difficulty: 4,
      // A gated wall down the middle: windmill in the left alley, a slider in
      // the right one. Pick a side, time your run, cross at the gate.
      build: function (BG) {
        var b = new HoleBuilder();
        base(b, BG);
        b.add(BG.blocks.wall(1, 1, 5), 0, 3.5);           // central wall, z 1..6
        b.add(BG.blocks.wall(1, 1, 5), 0, -3.5);          // central wall, z -6..-1 (gate z -1..1)
        b.add(BG.blocks.wall(1, 1, 6), -5, 0);            // left alley wall, x -5.5..-4.5, z -3..3
        b.add(BG.blocks.windmill(1.6, 1.2), -2.5, 0);      // guards the left alley
        var pathC = [{ x: 2, z: 0 }, { x: 6, z: 0 }];
        b.addMover(BG.blocks.mover(2, 1, 1, pathC, 1.3), pathC); // slides across the right alley
        var tee = { x: 0, z: 7 };
        var hole = { x: 0, z: -7, radius: CUP };
        teeAndCup(b, BG, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: 2.5, z: 4 }, { x: -2.5, z: -4 }]
        });
      }
    },
    {
      id: 'hole-8',
      name: 'Zigzag',
      par: 4,
      difficulty: 4,
      // Three alternating walls; weave right, left, right between them.
      build: function (BG) {
        var b = new HoleBuilder();
        base(b, BG);
        b.add(BG.blocks.wall(10, 1, 1), -3, 3);           // from the left, z 2.5..3.5
        b.add(BG.blocks.wall(10, 1, 1), 3, 0);            // from the right, z -0.5..0.5
        b.add(BG.blocks.wall(10, 1, 1), -3, -3);          // from the left, z -3.5..-2.5
        var tee = { x: -6.5, z: 6.5 };
        var hole = { x: 6.5, z: -6.5, radius: CUP };
        teeAndCup(b, BG, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: 5, z: 1.5 }, { x: -5, z: -1.5 }]
        });
      }
    },
    {
      id: 'hole-9',
      name: 'Grand Finale',
      par: 5,
      difficulty: 5,
      // Everything at once: a slider, a windmill, a water band with bridges,
      // and a ramp jump over the last wall (or around its right end).
      build: function (BG) {
        var b = new HoleBuilder();
        base(b, BG);
        var pathD = [{ x: -6, z: 5 }, { x: 6, z: 5 }];
        b.addMover(BG.blocks.mover(2, 1, 1, pathD, 1.1), pathD);
        b.add(BG.blocks.windmill(2, 1.5), 0, 2);
        b.add(BG.blocks.water(16, 2), 0, -1.5);           // water band, z -2.5..-0.5
        b.add(BG.blocks.bridge(3, 3, 0.25), -4, -1.5);     // west bridge over the band
        b.add(BG.blocks.bridge(3, 3, 0.25), 4, -1.5);      // east bridge over the band
        b.add(BG.blocks.wall(12, 1.2, 1), -2, -5);        // last wall, x -8..4, z -5.5..-4.5
        // Ramps rise toward local +z; the ball travels toward -z, so the
        // up-ramp has rotY=PI and the down-ramp rotY=0 (see hole 5).
        b.add(BG.blocks.ramp(3, 2.4, 1.2, Math.PI), 0, -3.7); // up-ramp, z -4.9..-2.5
        b.add(BG.blocks.ramp(3, 2.4, 1.2, 0), 0, -6.4);      // down-ramp, z -7.6..-5.2
        var tee = { x: 0, z: 7 };
        var hole = { x: 3.5, z: -7, radius: CUP };
        teeAndCup(b, BG, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: -6, z: 6.5 }, { x: 6, z: -3.5 }, { x: -3, z: -7 }]
        });
      }
    }
  ];

  BG.holes = holes;
})();
