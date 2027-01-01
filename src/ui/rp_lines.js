/**
 * The line « Power lines » of the Display menu of the Route Planner, that it does not have. With rp.js, rp_ground.js and rp_lists.js, the
 * only files that touch the Route Planner: the same rules hold here.
 */

/* global I18N, DSP_ROWS, dspState, dspToggle, dspSync */

const POWER_LINES = 'powerLines', KEY = 'power_lines_v1';
const TEXTS = { 'mg.lines': 'display.powerLines', 'mg.lines.tip': 'display.powerLines.tip', 'mg.lines.off': 'check.notLooked.noLines' };

/** Are the lines wanted on the map? Kept on the device. */
export const linesShown = () => localStorage.getItem(KEY) !== 'hidden';

let knowsLines = () => false;
/** Whether the lines of this map are known, for the menu. @param {() => boolean} fn */
export const setKnowsLines = fn => { knowsLines = fn; };

/** @param {Record<'fr'|'en', Record<string, string>>} texts  our dictionaries @param {() => string} language @param {() => void} tell */
export function addLinesToMenu(texts, language, tell) {
  for (const code of ['fr', 'en']) for (const [key, ours] of Object.entries(TEXTS)) I18N[code][key] = texts[code][ours];
  DSP_ROWS.splice(DSP_ROWS.findIndex(({ k }) => k === 'threats') + 1, 0, { g: '', k: POWER_LINES, l: 'mg.lines' });
  const [innerState, innerToggle] = [dspState, dspToggle];
  dspState = k => {
    if (k !== POWER_LINES) return innerState(k);
    const isKnown = knowsLines();
    return { on: isKnown && linesShown(), off: !isKnown, tip: I18N[language()][isKnown ? 'mg.lines.tip' : 'mg.lines.off'] };
  };
  dspToggle = k => {
    if (k !== POWER_LINES) return innerToggle(k);
    if (!knowsLines()) return;
    localStorage.setItem(KEY, linesShown() ? 'hidden' : 'shown');
    dspSync();
    tell();
  };
}
