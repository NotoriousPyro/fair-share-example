/* Real Car — daylight atmosphere data.
 *
 * Sun azimuth is clockwise from north (-Z), with east (+X) at 90 degrees;
 * elevation is above the horizon. The angles are the rounded equivalent of
 * the daylight direction (70, 110, 45). Distances are meters and colors are
 * CSS hex values. Horizon and fog share a color so they join cleanly.
 *
 * Pure data, classic script, self-registers on window.RC. No THREE, no DOM.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.atmosphere = {
  sun: {
    azimuthDeg: 122.7,
    elevationDeg: 52.9,
    intensity: 2.2,
    color: '#fff1de',
    shadowNormalBias: 0.08,
    shadowCamera: {
      left: -130,
      right: 130,
      top: 130,
      bottom: -130,
      near: 20,
      far: 320
    }
  },
  fog: {
    color: '#9ec4e4',
    near: 90,
    far: 420
  },
  ambient: {
    color: '#cfe4ff',
    intensity: 0.9
  },
  sky: {
    topColor: '#72a7d8',
    horizonColor: '#9ec4e4'
  }
};
