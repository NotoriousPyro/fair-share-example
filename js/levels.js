/* Toy Trains — the five levels. Each level pre-places the depot, the houses
   and a few fixed pieces (shown grey, they cannot be moved); the player lays
   the rest of the track. Par times are in seconds of driving.
   Levels 3 to 5 have a pair of junctions: the first one picks the north or
   the south route, the second one must match it or the train stops at the
   buffer and the hint suggests switching it. */
window.TT = window.TT || {};
TT.levels = (function () {
  'use strict';

  function p(x, z, type, rot, state) {
    var piece = { x: x, z: z, type: type, rot: rot || 0, fixed: true };
    if (type === 'junction') piece.state = state || 'a';
    return piece;
  }

  function list() {
    return [
      {
        id: 'level-1',
        name: 'First loop',
        cols: 8, rows: 8, par: 60,
        fixed: [
          p(6, 2, 'curve', 2), p(6, 5, 'curve', 3), p(1, 5, 'curve', 0), p(1, 2, 'curve', 1),
          p(2, 2, 'straight', 0), p(4, 2, 'straight', 0), p(6, 3, 'straight', 1)
        ],
        depot: { x: 2, z: 2 },
        houses: [
          { x: 4, z: 2, color: '#e06666', wants: 1 },
          { x: 6, z: 3, color: '#6fa8dc', wants: 1 }
        ]
      },
      {
        id: 'level-2',
        name: 'Three houses',
        cols: 9, rows: 9, par: 90,
        fixed: [
          p(7, 2, 'curve', 2), p(7, 6, 'curve', 3), p(1, 6, 'curve', 0), p(1, 2, 'curve', 1),
          p(2, 2, 'straight', 0), p(5, 2, 'straight', 0),
          p(7, 4, 'straight', 1), p(3, 6, 'straight', 0)
        ],
        depot: { x: 2, z: 2 },
        houses: [
          { x: 5, z: 2, color: '#e06666', wants: 1 },
          { x: 7, z: 4, color: '#93c47d', wants: 1 },
          { x: 3, z: 6, color: '#6fa8dc', wants: 1 }
        ]
      },
      {
        id: 'level-3',
        name: 'Switch',
        cols: 10, rows: 10, par: 120,
        fixed: [
          p(3, 4, 'junction', 0, 'a'), p(6, 4, 'junction', 2, 'b'),
          p(3, 2, 'curve', 1), p(6, 2, 'curve', 2), p(3, 6, 'curve', 0), p(6, 6, 'curve', 3),
          p(8, 4, 'curve', 3), p(8, 1, 'curve', 2), p(1, 1, 'curve', 1), p(1, 4, 'curve', 0),
          p(2, 4, 'straight', 0),
          p(4, 2, 'straight', 0), p(4, 6, 'straight', 0), p(4, 1, 'straight', 0)
        ],
        depot: { x: 2, z: 4 },
        houses: [
          { x: 4, z: 2, color: '#e06666', wants: 1 },
          { x: 4, z: 6, color: '#6fa8dc', wants: 1 },
          { x: 4, z: 1, color: '#93c47d', wants: 1 }
        ]
      },
      {
        id: 'level-4',
        name: 'Long haul',
        cols: 11, rows: 11, par: 150,
        fixed: [
          p(3, 5, 'junction', 0, 'a'), p(7, 5, 'junction', 2, 'b'),
          p(3, 3, 'curve', 1), p(7, 3, 'curve', 2), p(3, 7, 'curve', 0), p(7, 7, 'curve', 3),
          p(9, 5, 'curve', 3), p(9, 1, 'curve', 2), p(1, 1, 'curve', 1), p(1, 5, 'curve', 0),
          p(2, 5, 'straight', 0),
          p(5, 3, 'straight', 0), p(5, 7, 'straight', 0),
          p(5, 1, 'straight', 0), p(8, 5, 'straight', 0)
        ],
        depot: { x: 2, z: 5 },
        houses: [
          { x: 5, z: 3, color: '#e06666', wants: 1 },
          { x: 5, z: 7, color: '#6fa8dc', wants: 1 },
          { x: 5, z: 1, color: '#93c47d', wants: 1 },
          { x: 8, z: 5, color: '#f6b26b', wants: 1 }
        ]
      },
      {
        id: 'level-5',
        name: 'Grand circuit',
        cols: 12, rows: 12, par: 180,
        fixed: [
          p(3, 6, 'junction', 0, 'a'), p(8, 6, 'junction', 2, 'b'),
          p(3, 3, 'curve', 1), p(8, 3, 'curve', 2), p(3, 9, 'curve', 0), p(8, 9, 'curve', 3),
          p(10, 6, 'curve', 3), p(10, 1, 'curve', 2), p(1, 1, 'curve', 1), p(1, 6, 'curve', 0),
          p(2, 6, 'straight', 0),
          p(5, 3, 'straight', 0), p(6, 9, 'straight', 0), p(5, 1, 'straight', 0),
          p(9, 6, 'straight', 0), p(1, 4, 'straight', 1)
        ],
        depot: { x: 2, z: 6 },
        houses: [
          { x: 5, z: 3, color: '#e06666', wants: 1 },
          { x: 6, z: 9, color: '#6fa8dc', wants: 1 },
          { x: 5, z: 1, color: '#93c47d', wants: 1 },
          { x: 9, z: 6, color: '#f6b26b', wants: 1 },
          { x: 1, z: 4, color: '#8e6bbf', wants: 1 }
        ]
      }
    ];
  }

  return { list: list };
})();
