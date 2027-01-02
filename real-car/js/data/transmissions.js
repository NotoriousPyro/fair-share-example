/* Real Car — the stock transmission of each kind of vehicle.
 *
 * RC.data.transmissions[kind] = { ratios (first to top), final, upRpm: engine
 * speed it shifts up at on full throttle, shiftTime: s a change takes }
 * kind: a profile of js/vehicle-handling.js. Pure data. */
window.RC = window.RC || {};
RC.data = RC.data || {};
RC.data.transmissions = {
  compact: { ratios: [4.68, 2.77, 1.92, 1.44, 1.08], final: 5.0, upRpm: 5500, shiftTime: 0.25 },
  sedan: { ratios: [4.23, 2.72, 1.9, 1.41, 0.98], final: 5.0, upRpm: 5600, shiftTime: 0.25 },
  sports: { ratios: [4.48, 2.98, 2.17, 1.67, 1.33, 1.08, 0.82], final: 5.5, upRpm: 5800, shiftTime: 0.12 },
  van: { ratios: [3.62, 2.17, 1.48, 1.08], final: 4.8, upRpm: 4600, shiftTime: 0.4 },
  police: { ratios: [4.85, 2.98, 2.15, 1.62, 1.29, 0.96], final: 5.0, upRpm: 5700, shiftTime: 0.18 },
  truck: { ratios: [4.74, 2.84, 2.03, 1.58, 1.23, 0.98], final: 5.5, upRpm: 4600, shiftTime: 0.5 },
  bike: { ratios: [5.0, 2.8, 1.88, 1.41, 1.07, 0.88], final: 4.5, upRpm: 6000, shiftTime: 0.15 }
};
