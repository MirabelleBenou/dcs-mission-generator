/** The sentence of a refusal: `refusal.<code>` in src/i18n, or `refusal.<code>.<why>` when the reason has a text of its own. */
import { hasText, t } from './i18n.js';
import { message } from './kit.js';
import { theatreName } from './rp.js';
import { hourText, sideName, typeName } from './words.js';

/** How the params that are names of the program are written for the user; the others go in as they are. */
const WRITTEN = {
  type: type => typeName(type),
  side: sideName,
  theatre: theatreName,
  earliestS: hourText,
  minimum: Math.ceil,
  maximum: Math.floor,
  bandsMhz: bands => bands.map(([low, high]) => `${low}–${high}`).join(', '),
};

/** @param {{ code: string, params: Object }} error  as `store.run` gives it */
export function refusalText({ code, params = {} }) {
  if (code === 'OPERATION_FAILED') return refusalText(params);
  const key = [`refusal.${code}.${params.why ?? params.kind}`, `refusal.${code}`].find(hasText);
  return key ? t(key, written(params)) : t('refusal.other', { code });
}

function written(params) {
  return Object.fromEntries(Object.entries(params).map(([name, value]) =>
    [name, value !== null && WRITTEN[name] ? WRITTEN[name](value) : value]));
}

/** Says a refusal at the bottom of the page. @param {{ code: string, params: Object }} error */
export const sayRefusal = error => message(refusalText(error), { kind: 'error' });
