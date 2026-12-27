/** The sentence of a refusal: `refusal.<code>` in src/i18n, filled with its params. */
import { hasText, t } from './i18n.js';
import { message } from './kit.js';

/** @param {{ code: string, params: Object }} error  as `store.run` gives it */
export function refusalText({ code, params }) {
  const key = `refusal.${code}`;
  return hasText(key) ? t(key, params) : t('refusal.other', { code });
}

/** Says a refusal at the bottom of the page. @param {{ code: string, params: Object }} error */
export const sayRefusal = error => message(refusalText(error), { kind: 'error' });
