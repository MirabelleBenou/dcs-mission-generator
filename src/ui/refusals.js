/** The sentence of a refusal: `refusal.<code>` in src/i18n, or `refusal.<code>.<why>` when the reason has a text of its own. */
import { hasText, t } from './i18n.js';
import { message } from './kit.js';
import { theatreName } from './rp.js';
import { anyTypeName, distanceText, hourText, number, sideName } from './words.js';

/** How the params that are names of the program are written for the user; the others go in as they are. */
const WRITTEN = {
  type: anyTypeName,
  side: sideName,
  theatre: theatreName,
  earliestS: hourText,
  minimum: Math.ceil,
  maximum: Math.floor,
  detour: number,
  module: name => t(`module.${name}`),
  bandsMhz: bands => bands.map(([low, high]) => `${low}–${high}`).join(', '),
};

/** @param {{ code: string, params: Object }} error  as `store.run` gives it */
export function refusalText({ code, params = {} }) {
  if (code === 'OPERATION_FAILED') return refusalText(params);
  return sentence('refusal', code, params);
}

/** What an operation did but wants the user to know: `warning.<code>`. @param {{ code: string, params: Object }} warning */
export const warningText = ({ code, params }) => sentence('warning', code, params);

function sentence(family, code, params) {
  const key = [`${family}.${code}.${params.why ?? params.field ?? params.kind}`, `${family}.${code}`].find(hasText);
  return key ? t(key, written(params)) : t(`${family}.other`, { code });
}

/** What is given in metres is said under another name, with its unit: `{distance}` for `distanceM`. */
const LENGTHS = { distanceM: 'distance', lengthM: 'length', rangeM: 'range' };

/** The values of a sentence, as the user reads them. @param {Object} params */
export function written(params) {
  const lengths = Object.keys(LENGTHS).filter(name => Number.isFinite(params[name]))
    .map(name => [LENGTHS[name], distanceText(params[name])]);
  return Object.fromEntries([...Object.entries(params).map(([name, value]) =>
    [name, value !== null && WRITTEN[name] ? WRITTEN[name](value) : Array.isArray(value) ? value.join(', ') : value]), ...lengths]);
}

/** Says a refusal at the bottom of the page. @param {{ code: string, params: Object }} error */
export const sayRefusal = error => message(refusalText(error), { kind: 'error' });
