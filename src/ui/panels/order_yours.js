/** « Your flight », the first card of the order: what the user flies, on which side and when. Nothing is chosen for him. */
import { clock } from '../../core/views.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, numberField, section, segmented } from '../kit.js';
import { keepOpen } from '../rp.js';
import { sideLabel } from '../side.js';
import { composition, listText, sideName, spoken } from '../words.js';
import { USUAL_DATES, dateFor, flightsThere, missingIn, yearFor } from './asked.js';
import { withCast, withFoes } from './cover.js';
import { baseName, cardText, flightFields, flightTitle, hasRoles } from './order_card.js';

const FOLD = 'order.yours';
/** The field that says each of the things that a draw cannot do without. */
const FIELDS = { type: 'order.type.0', kind: 'order.kind=helicopter', side: 'order.side=blue', period: 'order.period=coldWar' };

/** « Choisis ton appareil » */
export const askFor = lack => t('order.choose', { what: t(`order.lack.${lack}`) });

/** « Choisis d’abord ton appareil, ton camp et la période. », or '' */
export function askFirst(state, order) {
  const lacks = missingIn(state, order).map(lack => t(`order.lack.${lack}`));
  return lacks.length ? t('order.choose.first', { list: listText(lacks) }) : '';
}

/** Opens the card at the field where it is said. @param {() => void} refresh  writes the form again */
export function goTo(lack, refresh) {
  keepOpen(FOLD, true);
  refresh();
  setTimeout(() => {                                          // once the lists are dressed: the button of one is what is seen
    const field = document.querySelector(`.mg-panel [name="${FIELDS[lack]}"]`);
    const shown = field?.matches('select') ? field.parentElement.querySelector('button') : field;
    shown?.scrollIntoView({ block: 'center' });
    shown?.focus({ preventScroll: true });
  });
}

/** @param {(changes: Object) => void} change */
export function yoursPart(app, order, change) {
  const { state } = app.store ?? {}, { side, period, withFlights, flights: [flight, ...others] } = order;
  const there = state && side ? flightsThere(state, side) : [], hasCard = !there.length && withFlights, year = yearFor(state, period);
  // those who come with this flight are those of its side, of its year and of what it does
  const setWithCast = changes => change(withCast(state, order, changes));
  const setFlights = changes => change(withFoes(state, order, changes));
  const own = hasCard ? yourCard(app, order, { year, remove: () => setFlights({ flights: others }), change: changes =>
    ('type' in changes || 'role' in changes ? setWithCast : setFlights)({ flights: [{ ...flight, ...changes }, ...others] }) })
    : { first: [], last: [] };
  const choice = (name, value, options, onChange) =>
    segmented({ label: t(`order.${name}`), name: `order.${name}`, value, options, onChange });
  const what = there.length ? t('order.flightsThere', { n: there.length }) : !withFlights ? t('order.flights.none')
    : flight.type ? cardText(app, flight, year) : '';
  return section({ id: FOLD, title: hasCard ? flightTitle(order, 0) : t('order.flights'),
    summary: [what, side && sideName(side).toLowerCase(), period && t(`period.${period}`).toLowerCase()].filter(Boolean).join(', '), body: [
    ...there.map(group => el('p', {}, el('b', {}, group.name), ` ${composition(group)}`)),
    there.length > 0 && note(t('order.flightsThere.text')),
    ...own.first,
    ...(there.length || withFlights ? [] : withoutFlights(order, change)),
    choice('side', side, ['blue', 'red'].map(value => ({ value, label: sideLabel(value) })), value => setWithCast({ side: value })),
    choice('period', period, ['coldWar', 'modern'].map(value => ({ value, label: t(`period.${value}`) })), value =>
      setWithCast({ period: value })),
    state && dateFor(state, period) !== clock(state).date && note(t('order.newDate', { date: spoken().date(USUAL_DATES[period]) })),
    ...own.last,
    !there.length && segmented({ label: t('order.withFlights'), name: 'order.withFlights', value: String(withFlights), onChange: value =>
      setFlights({ withFlights: value === 'true' }),
      options: [{ value: 'true', label: t('order.flights.here') }, { value: 'false', label: t('order.flights.no') }] }),
  ].filter(Boolean) });
}

/** What one flies comes before the side and the period, and the details after. */
function yourCard(app, { flights }, { year, change, remove }) {
  const [flight] = flights, fields = flightFields(app, flight, { index: 0, year, change });
  const from = baseName(app, flight.airfieldId) ?? t('order.any'), crew = t(`order.crew.${flight.crew ?? 'players'}`).toLowerCase();
  return { first: [el('div', { class: 'mg-two' }, fields.type, fields.count), fields.tooRecent, hasRoles(flight.type) && fields.role],
    last: [section({ id: `${FOLD}.more`, title: t('order.yours.more'), open: false, summary: `${from}, ${crew}`,
      body: [fields.base, fields.crew] }),
    flight.crew === 'ai' && flights.length > 1 && button({ label: t('order.removeFlight'), icon: 'trash', name: 'order.removeFlight.0',
      onClick: remove })] };
}

function withoutFlights({ expected, kind }, set) {
  return [note(t('order.noFlights.text')),
    numberField({ label: t('order.expected'), name: 'order.expected', value: expected, min: 1, max: 40, onChange: value =>
      set({ expected: value }) }),
    segmented({ label: t('order.kind'), name: 'order.kind', value: kind, onChange: value => set({ kind: value }),
      options: ['plane', 'helicopter'].map(value => ({ value, label: t(`order.kind.${value}`) })) })];
}
