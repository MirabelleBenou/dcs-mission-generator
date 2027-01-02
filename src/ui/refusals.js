/** The sentence of a refusal: `refusal.<code>` in src/i18n, or `refusal.<code>.<why>` when the reason has a text of its own. */
import { hasText, t } from './i18n.js';
import { message } from './kit.js';
import { baseTitle } from './names.js';
import { theatreName } from './rp.js';
import { distanceText, speedText } from './units.js';
import { anyTypeName, hourText, number, sideName, taskName } from './words.js';

/** How the params that are names of the program are written for the user; the others go in as they are. */
const WRITTEN = {
  type: anyTypeName,
  base: baseTitle,
  wanted: baseTitle,
  airfield: baseTitle,
  ship: anyTypeName,
  types: types => types.map(anyTypeName).join(', '),
  side: sideName,
  theatre: theatreName,
  earliestS: hourText,
  downS: hourText,
  limitS: hourText,
  minimum: Math.ceil,
  maximum: Math.floor,
  detour: number,
  module: name => t(`module.${name}`),
  has: taskName,
  tasks: tasks => tasks.map(taskName).join(', '),
  massKg: Math.round,
  maxKg: Math.round,
  bandsMhz: bands => bands.map(([low, high]) => `${low}–${high}`).join(', '),
};

/** @param {{ code: string, params: Object }} error  as `store.run` gives it */
export function refusalText({ code, params = {} }) {
  if (code === 'OPERATION_FAILED') return refusalText(params);
  return sentence('refusal', code, params);
}

/** What the check of the ground says of it. @param {{ why: string, type: string }} unusual  as `store.run` gives it */
export const groundText = ({ why, type }) => `⚠ ${t(`check.BAD_GROUND.${why}`, { type: anyTypeName(type) })}`;

/** What an operation did but wants the user to know: `warning.<code>`. @param {{ code: string, params: Object }} warning */
export const warningText = ({ code, params }) => sentence('warning', code, params);

function sentence(family, code, params) {
  const why = params.why ?? params.field ?? params.kind ?? (params.needs ? 'needs' : '');
  const key = [`${family}.${code}.${why}`, `${family}.${code}`].find(hasText);
  return key ? t(key, { n: params.maximum, ...written(params) }) : t(`${family}.other`, { code });
}

/** The measures that a sentence gives in the units of the user, under a name without a unit. */
const MEASURES = { distanceM: ['distance', distanceText], lengthM: ['length', distanceText], rangeM: ['range', distanceText],
  speedKmh: ['speed', speedText] };

/** The values of a sentence, as the user reads them. @param {Object} params */
export function written(params) {
  const measures = Object.entries(MEASURES).filter(([name]) => typeof params[name] === 'number')
    .map(([name, [said, write]]) => [said, write(params[name])]);
  return Object.fromEntries([...measures, ...Object.entries(params).map(([name, value]) =>
    [name, value !== null && WRITTEN[name] ? WRITTEN[name](value) : Array.isArray(value) ? value.join(', ') : value])]);
}

/** Says a refusal at the bottom of the page. @param {{ code: string, params: Object }} error */
export const sayRefusal = error => message(refusalText(error), { kind: 'error' });
