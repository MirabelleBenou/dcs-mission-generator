/** An hour of the mission, as the clock of the theatre says it: the core counts seconds from the start of the mission. */
import { clock } from '../../../core/views.js';
import { t } from '../../i18n.js';
import { textField } from '../../kit.js';
import { hourText } from '../../words.js';

const DAY_S = 86400, HOUR_S = 3600, MINUTE_S = 60;

/** « 05:50 ». @param {number} seconds  from the start of the mission */
export const hourOf = ({ state }, seconds) => hourText(clock(state).startS + seconds);

/**
 * An hour to type, or none. One that is before the start of the mission is that of the next day.
 * @param {import('../../app.js').App} app
 * @param {{ label: string, name: string, value?: number, fromStart?: boolean, onChange: (seconds: number | undefined) => string }} options
 *   `value`: in seconds from the start of the mission; `fromStart`: may it be the start itself?
 */
export function hourField({ store }, { label, name, value, fromStart, onChange }) {
  const startS = Math.floor(clock(store.state).startS / MINUTE_S) * MINUTE_S;
  return textField({ label, name, type: 'time', value: value === undefined ? '' : hourOf(store, value), onChange: () => {},
    check: typed => {
    if (!typed) return onChange(undefined);
    const [hours, minutes] = typed.split(':').map(Number), after = (hours * HOUR_S + minutes * MINUTE_S - startS + DAY_S) % DAY_S;
    return after || fromStart ? onChange(after) : t('hour.isStart', { hour: typed });
  } });
}
