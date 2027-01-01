/** « 24 véhicules, 3 navires, 3 vols, 1 ravitailleur »: how much some groups are. No DOM, so that it runs in Node too. */
import { kindOfSlot } from '../../engine/names.js';
import { t } from '../i18n.js';

/** Our flights alone, as on the timeline, then those that serve them all. @param {import('../../core/views.js').GroupView[]} some */
export function countText(some) {
  const [ground, ships] = ['vehicle', 'ship'].map(sort => some.filter(({ category }) => category === sort)
    .reduce((sum, { units }) => sum + units.length, 0));
  const flights = some.filter(({ meta }) => meta?.role === 'flight').length;
  const [radars, tankers] = ['awacs', 'tanker'].map(kind => some.filter(({ meta }) => kindOfSlot(meta?.slot ?? '') === kind).length);
  return [ground && t('finish.ground', { n: ground }), ships && t('count.ships', { n: ships }),
    flights && t('count.flights', { n: flights }), radars && t('count.awacs', { n: radars }),
    tankers && t('count.tankers', { n: tankers })].filter(Boolean).join(', ');
}
