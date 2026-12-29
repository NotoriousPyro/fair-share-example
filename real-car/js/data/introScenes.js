/* Real Car — intro scene data.
 *
 * RC.data.introScenes = [ { card, textRef, camera, props, durationMs } ... ]
 *
 * One entry per intro card of mission-texts.md ("Intro cards", cards 1-5,
 * in order). Each entry composes the card's "Scene" line as a small 3D
 * vignette: props are model instances on the ground plane (y = 0) at world
 * map coordinates, camera is a world-space position/target pair.
 *
 * Conventions (plan addendum 6, same as the other js/data files): classic
 * script, self-registers via window.RC, pure data, no THREE, no DOM.
 * Units meters; +Y up; north = -Z; east = +X (map-layout.md sec.1).
 * Model names are dotted paths under RC.models and every one exists in the
 * plan addendum 2 interface list. Models keep their authored orientation:
 * POI buildings at rotationY 0 (final ruling v3 — never rotated), props
 * face -Z at rotationY 0.
 *
 * Fields:
 * - card: 1..5, the mission-texts.md intro card number, in order.
 * - textRef: path from window.RC to the card's text object in
 *   RC.data.missions.intro.cards (texts verbatim from mission-texts.md).
 * - camera: { pos: {x,y,z}, target: {x,y,z} } world-space vignette camera.
 *   Framing pass: cards 1-2 use a low eye-level camera (y 1.7) so the
 *   figures read against the horizon instead of from above; card 3 uses a
 *   centered windshield view (pos -497,1.35,-152.6, target -497,0.9,-150.3)
 *   — the review's inside-view option: dad and the wheel read through the
 *   windshield opening with the street behind, no cut edge at portrait.
 *   Landscape dolly (js/intro.js showCard): on screens wider than tall the
 *   yard cards slide the camera along the view ray toward the target
 *   (factor max(0.5, min(1, 0.9/aspect))) so the figures read larger —
 *   portrait keeps the data camera exactly. Verified by projecting every
 *   prop's bounding box through the live vignette camera (PerspectiveCamera,
 *   62 deg): at 390x844 portrait the pinned content's worst NDC is maxX
 *   0.73 on the yard cards (all three kids and the ball inside with
 *   margin) and on card 3 wheel maxX 0.91, dad maxX 0.84 packed / 0.70
 *   fallback (the content pin — wheel and dad framed — holds,
 *   measured); at 1280x720 with the dolly everything sits inside (yard
 *   worst maxX 0.47, card 3 wheel maxX 0.24, dad maxX 0.22 packed /
 *   0.18 fallback). Background context props
 *   (fence runs, one tree edge) may pass NDC 1 at portrait — they are
 *   scenery, not pinned content. Card 5 keeps its pulled-back camera
 *   (EMERGENCY sign and entrance in frame at both sizes); its ground is
 *   paved, card 3's base is grass with the road strip on top.
 * - wideCamera: optional, same shape as camera; js/intro.js uses it
 *   instead of camera on screens clearly wider than tall (aspect > 1.3).
 * - props: [ { model, x, z, rotationY, variant?, scale? } ] — variant is
 *   optional and model-specific: characters.pedestrian takes 0..2 (the
 *   pedestrian(variant) argument — the yard uses variant 0 only: variant 1
 *   is a businesswoman in the current pack and variant 2 is character-dad,
 *   a grown man; real child models are a separate later task, the shrunk
 *   variant-0 men are the accepted stopgap; until the index.html wiring
 *   loads js/assets/models.js, js/intro.js resolves the fallback to
 *   the nature.friend kid figures, same variant slots); nature.fence takes
 *   its length in meters; nature.tree takes 0 round / 1 conifer / 2 fruit;
 *   buildings.house takes a variant that picks colors and size; absent
 *   means the model's default. scale is an optional multiplier applied by
 *   js/intro.js buildProp — the yard kids carry 0.75 to read child-sized
 *   against the packed adult figures (1.35 m measured; the nature.friend
 *   fallback is already kid-sized and ignores it), and characters.dadSeated
 *   carries 0.78, a stopgap until the seat-fit task lands (the new packed
 *   dad measures 1.80 m seated against the cockpit roof bottom at 1.52 m;
 *   remove this scale when that task merges).
 * - road: optional { x, z, width, length } — the street strip js/intro.js
 *   buildRoad lays over the grass base (asphalt, solid white edge lines at
 *   +/-width/2, dashed centerline, 3 m raised sidewalks); card 3 uses it
 *   for 1st Ave (centerline x = -500, class "street", map-layout sec.4/9).
 * - durationMs: 0 on every card — no card auto-advances on a timer.
 *   Cards 1-3 advance on input (click, tap, Space, Enter), card 4 stays
 *   in the HUD until the hospital is reached, card 5 waits for
 *   dismissal — per the mission-texts.md intro flow and the advance
 *   metadata of RC.data.missions.intro.cards, which pin no timers.
 *
 * Scene composition per card (mission-texts.md "Scene" lines):
 * - Card 1 "Yard, ball, friends.": the yard next to the player start
 *   (map sec.9 START (-497,-150) "next to the park"; park block sec.7
 *   x -500..-400, z -200..-100). Yard center (-470,-150) on the park
 *   grass, 30 m clear of the 1st Ave centerline (sec.1 clearance).
 *   One yardBall at the center, three friends around it, each rotated
 *   to face the ball — characters.pedestrian variant 0 only (variant 1
 *   is a businesswoman in the current pack, variant 2 is character-dad)
 *   with scale 0.75 so the packed adults read child-sized. Behind them a
 *   post-and-rail fence, three trees (round, conifer, fruit — the fruit
 *   tree stands off-axis so no canopy sits on a kid's head and the house
 *   door stays visible) and the house with its door facing the yard.
 * - Card 2 "Same yard; source hidden.": identical yard, camera and
 *   props as card 1. No shooter, weapon, wound or gore model exists or
 *   is referenced (mission-texts.md content rule).
 * - Card 3 "Car interior; Dad seated. No wound detail.": the cockpit
 *   interior at the player start (-497,-150), the car facing north (-Z)
 *   as at spawn, parked on 1st Ave — the road data lays the street
 *   (edge lines, dashed centerline, sidewalks) over a grass base, and
 *   the props add the street context the review asked for: a whole
 *   parked sedan in the west parking lane, a fence, trees and a house
 *   across the road. Per the cockpit.js header all part groups share one
 *   interior origin (their geometry is pre-offset inside each group,
 *   driver looks towards -Z, driver eye at local (0,1.2,0)); the
 *   passenger seat is the driver seat group shifted +0.56 in x, as the
 *   cockpit.js header prescribes. The camera sits centered in front of
 *   the windshield looking in (the review's inside-view option): dad and
 *   the wheel read through the windshield opening with the street behind.
 *   Dad is listed in props as characters.dadSeated at the
 *   cockpit origin with scale 0.78 (stopgap until the seat-fit task
 *   lands), placed exactly like a cockpit part (his geometry is
 *   pre-offset into the passenger seat). No wound detail is modeled.
 * - Card 4 "Road and hospital marker.": the Main St view of the
 *   hospital driveway: the markerRing at the HOSPITAL marker (-250,-308,
 *   map sec.9) with the hospital building (-250,-355, sec.7) behind it,
 *   both at rotationY 0. During play this card stays in the HUD while
 *   the world itself provides the road (mission-texts.md intro flow).
 * - Card 5 "Hospital entrance.": the hospital building at (-250,-355)
 *   at rotationY 0, camera south of the driveway mouth (pulled back so
 *   the sign and entrance keep frame margin on phone and desktop),
 *   looking at the Main St (south) face entrance and canopy (sec.7).
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.introScenes = [
  {
    card: 1,
    textRef: 'RC.data.missions.intro.cards[0]',
    camera: {
      pos: { x: -470, y: 1.7, z: -136.5 },
      target: { x: -470, y: 1.05, z: -150 }
    },
    props: [
      { model: 'nature.yardBall', x: -470, z: -150, rotationY: 0 },
      { model: 'characters.pedestrian', x: -468, z: -148, rotationY: 0.7853981633974483, variant: 0, scale: 0.75 },
      { model: 'characters.pedestrian', x: -472, z: -148, rotationY: -0.7853981633974483, variant: 0, scale: 0.75 },
      { model: 'characters.pedestrian', x: -470, z: -153, rotationY: 3.141592653589793, variant: 0, scale: 0.75 },
      { model: 'nature.fence', x: -470, z: -157, rotationY: 1.5707963267948966, variant: 16 },
      { model: 'nature.tree', x: -474.5, z: -160, rotationY: 0, variant: 0 },
      { model: 'nature.tree', x: -465.5, z: -161, rotationY: 0, variant: 1 },
      { model: 'nature.tree', x: -472.5, z: -165, rotationY: 0, variant: 2 },
      { model: 'buildings.house', x: -470, z: -172, rotationY: 0, variant: 0 }
    ],
    durationMs: 0
  },
  {
    card: 2,
    textRef: 'RC.data.missions.intro.cards[1]',
    camera: {
      pos: { x: -470, y: 1.7, z: -136.5 },
      target: { x: -470, y: 1.05, z: -150 }
    },
    props: [
      { model: 'nature.yardBall', x: -470, z: -150, rotationY: 0 },
      { model: 'characters.pedestrian', x: -468, z: -148, rotationY: 0.7853981633974483, variant: 0, scale: 0.75 },
      { model: 'characters.pedestrian', x: -472, z: -148, rotationY: -0.7853981633974483, variant: 0, scale: 0.75 },
      { model: 'characters.pedestrian', x: -470, z: -153, rotationY: 3.141592653589793, variant: 0, scale: 0.75 },
      { model: 'nature.fence', x: -470, z: -157, rotationY: 1.5707963267948966, variant: 16 },
      { model: 'nature.tree', x: -474.5, z: -160, rotationY: 0, variant: 0 },
      { model: 'nature.tree', x: -465.5, z: -161, rotationY: 0, variant: 1 },
      { model: 'nature.tree', x: -472.5, z: -165, rotationY: 0, variant: 2 },
      { model: 'buildings.house', x: -470, z: -172, rotationY: 0, variant: 0 }
    ],
    durationMs: 0
  },
  {
    card: 3,
    textRef: 'RC.data.missions.intro.cards[2]',
    camera: {
      pos: { x: -497.0, y: 1.35, z: -152.6 },
      target: { x: -497.0, y: 0.9, z: -150.3 }
    },
    /* wide screens: from the dashboard, inside the windshield frame, so
       the edges of the cutaway cockpit stay out of the picture */
    wideCamera: {
      pos: { x: -497.0, y: 1.3, z: -151.3 },
      target: { x: -497.0, y: 1.05, z: -150.0 }
    },
    /* the street itself: 1st Ave centerline x = -500 (map-layout sec.9),
       class "street" — 12 m wide, edge lines at +/-6, 3 m raised
       sidewalks; built by js/intro.js buildRoad over the grass base */
    road: { x: -500, z: -150, width: 12, length: 800 },
    props: [
      { model: 'cockpit.frame', x: -497, z: -150, rotationY: 0 },
      { model: 'cockpit.dashboard', x: -497, z: -150, rotationY: 0 },
      { model: 'cockpit.wheel', x: -497, z: -150, rotationY: 0 },
      { model: 'cockpit.seat', x: -497, z: -150, rotationY: 0 },
      { model: 'cockpit.seat', x: -496.44, z: -150, rotationY: 0 },
      { model: 'characters.dadSeated', x: -497, z: -150, rotationY: 0, scale: 0.78 },
      { model: 'vehicles.sedan', x: -504.75, z: -138, rotationY: 3.141592653589793 },
      { model: 'nature.fence', x: -508, z: -138, rotationY: 0, variant: 16 },
      { model: 'nature.tree', x: -510, z: -134, rotationY: 0, variant: 1 },
      { model: 'nature.tree', x: -521, z: -115, rotationY: 0, variant: 0 },
      { model: 'buildings.house', x: -515, z: -122, rotationY: 3.141592653589793, variant: 0 }
    ],
    durationMs: 0
  },
  {
    card: 4,
    textRef: 'RC.data.missions.intro.cards[3]',
    camera: {
      pos: { x: -250, y: 5, z: -282 },
      target: { x: -250, y: 3, z: -330 }
    },
    props: [
      { model: 'street.markerRing', x: -250, z: -308, rotationY: 0 },
      { model: 'buildings.hospital', x: -250, z: -355, rotationY: 0 }
    ],
    durationMs: 0
  },
  {
    card: 5,
    textRef: 'RC.data.missions.intro.cards[4]',
    camera: {
      pos: { x: -250, y: 7.01, z: -285.5 },
      target: { x: -250, y: 4.8, z: -331 }
    },
    props: [
      { model: 'buildings.hospital', x: -250, z: -355, rotationY: 0 }
    ],
    durationMs: 0
  }
];
