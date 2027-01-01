/**
 * What the program says with codes, as the model reads it: each code with its sentence, that of the page, in English, whatever language
 * the page speaks. Nothing that goes to a model holds a code that it would have to guess. No DOM.
 */
import { inLanguage, t } from '../i18n.js';
import { whyNotLooked, wrongText } from '../panels/checks.js';
import { refusalText, warningText, written } from '../refusals.js';
import { whyText } from '../why.js';
import { firstText } from '../words.js';
import { isKnownTask, isLua } from './scripts.js';

/** Runs something whose texts are for the model. @template T @param {{ english: object }} env @param {() => T} run @returns {T} */
export const inEnglish = ({ english }, run) => inLanguage('en', english, run);

const MOST_NAMED = 12;

/** A check in a sentence, with the groups that it is about. */
export const checkSaid = ({ code, severity, params, refs = [] }) => ({ code, severity, says: wrongText({ code, params }),
  groups: [...new Set(refs.filter(({ kind }) => kind === 'group').map(({ id }) => id))].slice(0, MOST_NAMED) });

export const warningSaid = ({ code, params }) => ({ code, says: warningText({ code, params: params ?? {} }) });

/** What a file holds that no operation changes. */
const KEPT = { triggers: 'triggers that the file came with', goals: 'goals', drawings: 'drawings', scripts: 'scripts',
  otherFiles: 'other files', linkedZones: 'zones that follow a unit', linkedStatics: 'statics that follow a unit' };
export const keptSaid = (kept) => kept.map(({ what, count }) => `${count} ${KEPT[what]}`);

const problemSaid = ({ code, params = {} }) => ({ code, ...(params.field && { field: params.field }),
  says: firstText([`check.TRIGGER_TO_SEE.${code}`, 'check.TRIGGER_TO_SEE.wrong'], written(params)) });
const skippedSaid = ({ code, ...one }) => ({ ...one, code,
  says: code === 'OTHER_KIND' ? 'This group is not of the same kind.' : refusalText({ code }) });
const notLookedSaid = ({ code, why, types }) => ({ code,
  says: `${t(`check.${code}`)}: ${whyNotLooked(why, { ...(types && { types }) }, code)}` });

/** How each list of codes is said, by the name that it has in what an operation returns. */
const LISTS = { findings: checkSaid, notLooked: notLookedSaid, warnings: warningSaid, problems: problemSaid, skipped: skippedSaid,
  why: whyText };
const isCoded = (item) => typeof item === 'object' && item !== null && typeof item.code === 'string';

/** The text of a script goes nowhere: that there is one is all there is to know. These are the names that our operations give to one. */
const SCRIPT_KEYS = ['lua', 'script'];
const notShown = (text) => `a script of ${text.length} characters, that is not shown`;

/**
 * The same value without any text of these scripts, whatever it is under or inside of: the names above may miss one, and a file may have
 * its briefing read the text of a script. To call on all that goes out.
 * @param {*} value @param {string[]} scripts  as `scriptsIn` gives them
 */
export function withoutScripts(value, scripts) {
  if (typeof value === 'string') return scripts.reduce((text, script) => (text.includes(script) ? text.replaceAll(script, notShown(script))
    : text), value);
  if (Array.isArray(value)) return value.map((item) => withoutScripts(item, scripts));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, withoutScripts(item, scripts)]));
}

/** The same value with a sentence wherever there was a code. @param {*} value @param {object} tables */
export function withSentences(value, tables) {
  if (Array.isArray(value)) return value.map((item) => withSentences(item, tables));
  if (typeof value !== 'object' || value === null) return value;
  // that of a trigger of the file is the value of a blank
  if (value.type === 'script' && typeof value.start === 'string') return { ...value, start: notShown(value.start) };
  // a task of DCS as the file has it: nobody knows what one that is not on our lists does with what it is given
  if (typeof value.id === 'string' && typeof value.params === 'object' && !isKnownTask(value.id))
    return { ...value, params: 'this page does not know this task: what it is given is not shown' };
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name,
    typeof item === 'string' && isLua(name, value) ? notShown(item) : listSaid(name, item, tables)]));
}

function listSaid(name, item, tables) {
  if (SCRIPT_KEYS.includes(name) && typeof item === 'string') return notShown(item);
  const isFull = Array.isArray(item) && item.length > 0;
  if (isFull && name === 'traps') return item.map((code) => tables.triggerRecipes.traps[code].en);
  if (isFull && LISTS[name] && item.every(isCoded)) return item.map((one) => LISTS[name](one));
  return withSentences(item, tables);
}
