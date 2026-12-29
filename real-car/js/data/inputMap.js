/* Real Car — keyboard and phone touch input map.
 *
 * Key values are KeyboardEvent.code strings. PointerDrag is the road-view
 * drag gesture for a mouse or touch pointer, not a keyboard code.
 * PointerClick is a click or tap on the road view, not a keyboard code.
 * reload (R) and interact (E) are keyboard actions of the ammo and shop
 * mechanics; they have no touch rects here — the HUD creates one button
 * per action it renders, so their phone buttons belong to that HUD.
 * handbrake (Shift) and horn (H) are polled straight from the raw key
 * map by the car module (js/car.js) — core.js input.state() only
 * produces steer/throttle/brake, so these never reach it.
 * Touch rects are {x, y, w, h} normalized to the 390x844 portrait viewport
 * and measured from its top-left corner. The zones are disjoint and large
 * enough for fingers; the road view between them remains draggable.
 *
 * Pure data, classic script, self-registers on window.RC. No THREE, no DOM.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.inputMap = {
  keys: {
    accelerate: ['KeyW', 'ArrowUp'],
    brake: ['KeyS', 'ArrowDown'],
    steerLeft: ['KeyA', 'ArrowLeft'],
    steerRight: ['KeyD', 'ArrowRight'],
    camera: ['KeyC'],
    lookAround: ['PointerDrag'],
    enterExit: ['KeyF'],
    fire: ['Space', 'PointerClick'],
    reload: ['KeyR'],
    interact: ['KeyE'],
    handbrake: ['ShiftLeft', 'ShiftRight'],
    horn: ['KeyH'],
    pause: ['Escape'],
    mute: ['KeyM']
  },

  touch: {
    steeringLeft: { x: 0.04, y: 0.78, w: 0.20, h: 0.18 },
    steeringRight: { x: 0.28, y: 0.78, w: 0.20, h: 0.18 },
    gas: { x: 0.76, y: 0.78, w: 0.20, h: 0.18 },
    brake: { x: 0.52, y: 0.78, w: 0.20, h: 0.18 },
    cameraButton: { x: 0.76, y: 0.02, w: 0.20, h: 0.12 },
    pauseButton: { x: 0.76, y: 0.30, w: 0.20, h: 0.12 },
    enterExitButton: { x: 0.76, y: 0.44, w: 0.20, h: 0.12 },
    fireButton: { x: 0.76, y: 0.58, w: 0.20, h: 0.12 },
    muteButton: { x: 0.76, y: 0.16, w: 0.20, h: 0.12 }
  },

  landscapeNote: 'In landscape, keep steering at bottom left, pedals at bottom right and Camera/Mute/Pause at top right. Do not rotate these portrait rects; preserve disjoint touch zones and leave the center road view draggable.'
};
