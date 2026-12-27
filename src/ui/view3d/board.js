/** The board that the table lies on, in the colours of the theme: a line every 100 m, the four cardinal points. */
import { BOARD_M } from './camera.js';
import { TABLE_M } from './ground.js';

const BOARD_PX = 1024;

/** The colours of the page, as it writes them and as the graphics card wants them. @param {Element} element */
export function themeOf(element) {
  const style = getComputedStyle(element), read = name => style.getPropertyValue(name).trim();
  const css = { surface: read('--mg-surface'), text: read('--mg-text'), accent: read('--mg-accent') };
  return { css, surface: numbersOf(css.surface), accent: numbersOf(css.accent) };
}

/** Whatever way a colour is written, a pixel says what it is. @param {string} colour @returns {number[]}  from 0 to 1 */
export function numbersOf(colour) {
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  pen.fillStyle = colour;
  pen.fillRect(0, 0, 1, 1);
  return [...pen.getImageData(0, 0, 1, 1).data.slice(0, 3)].map(value => value / 255);
}

/** @param {{ surface: string, text: string, accent: string }} css @param {string} cardinals  'NESO': north, east, south, west */
export function paintBoard({ surface, text, accent }, cardinals) {
  const canvas = Object.assign(document.createElement('canvas'), { width: BOARD_PX, height: BOARD_PX }), pen = canvas.getContext('2d');
  const pxPerM = BOARD_PX / BOARD_M / 2, half = TABLE_M / 2, edge = (BOARD_M - half) * pxPerM;
  for (const [colour, share] of [[surface, 1], [text, 0.1]]) {
    pen.globalAlpha = share;
    pen.fillStyle = colour;
    pen.fillRect(0, 0, BOARD_PX, BOARD_PX);
  }
  pen.globalAlpha = 1;
  Object.assign(pen, { strokeStyle: accent, lineWidth: 6, textAlign: 'center', textBaseline: 'middle' });
  pen.strokeRect(0, 0, BOARD_PX, BOARD_PX);
  pen.translate(BOARD_PX / 2, BOARD_PX / 2);
  pen.fillStyle = text;
  for (let side = 0; side < 4; side++) {
    for (let metres = -half; metres <= half; metres += 100) {
      if (Math.abs(metres) <= half * 0.08) continue;                    // the letter is there
      const long = metres % 500 === 0;
      pen.globalAlpha = long ? 0.95 : 0.5;
      pen.fillRect(metres * pxPerM - 1, -half * pxPerM - edge * (long ? 0.3 : 0.17), long ? 2.4 : 1.4, edge);
    }
    pen.rotate(Math.PI / 2);
  }
  pen.globalAlpha = 1;
  pen.font = `700 ${edge * 0.58}px ${getComputedStyle(document.body).getPropertyValue('--f-ui') || 'sans-serif'}`;
  const out = half * pxPerM + edge * 0.62;
  [[0, -out], [out, 0], [0, out], [-out, 0]].forEach(([x, y], i) => {
    pen.fillStyle = i ? text : accent;
    pen.fillText(cardinals[i], x, y);
  });
  return canvas;
}
