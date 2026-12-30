/** « Main flight »: whom the mission is built around. Players fly it, or the AI; its aircraft is chosen, or left to the draw. */
import { loadTables } from '../../core/tables.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, note, notice, numberField, section, segmented } from '../kit.js';
import { composition } from '../words.js';
import { flightsThere, settingOf, yearFor } from './asked.js';
import { withCast, withFoes } from './cover.js';
import { baseName, cardText, flightFields, flightTitle, hasRoles } from './order_card.js';
import { attackFlight, lacksAttack } from './presets.js';

const FOLD = 'order.main';

/** @param {(changes: Object) => void} change */
export function mainPart(app, order, change) {
  const { state } = app.store ?? {}, { side, period, withFlights, flights: [flight, ...others] } = order;
  const there = state ? flightsThere(state, side) : [], hasCard = !there.length && withFlights, year = yearFor(state, period);
  const setFlights = changes => change(withFoes(state, order, changes));
  // those who come with this flight are those of what it does
  const setCard = changes => ('type' in changes || 'role' in changes ? change(withCast(state, order, { flights: [chosen(flight, changes),
    ...others] })) : setFlights({ flights: [{ ...flight, ...changes }, ...others] }));
  const what = there.length ? t('order.flightsThere', { n: there.length }) : withFlights ? cardText(app, flight, year)
    : t('order.flights.none');
  return section({ id: FOLD, title: hasCard ? flightTitle(0) : t('order.flights'), summary: what, body: [
    ...there.map(group => el('p', {}, el('b', {}, group.name), ` ${composition(group)}`)),
    there.length > 0 && note(t('order.flightsThere.text')),
    ...(hasCard ? mainCard(app, order, { year, change: setCard, setFlights: flights => setFlights({ flights }) }) : []),
    ...(there.length || withFlights ? [] : withoutFlights(order, change)),
    !there.length && segmented({ label: t('order.withFlights'), name: 'order.withFlights', value: String(withFlights), onChange: value =>
      setFlights({ withFlights: value === 'true' }),
      options: [{ value: 'true', label: t('order.flights.here') }, { value: 'false', label: t('order.flights.no') }] }),
  ].filter(Boolean) });
}

/** What is chosen by hand is no longer what was drawn; left to the draw again, the genre says what the flight is for. */
function chosen({ cast, ...flight }, changes) {
  const { role, ...rest } = { ...flight, ...changes };
  return { ...rest, ...(role && rest.type && { role }) };
}

function mainCard(app, order, { year, change, setFlights }) {
  const { flights } = order, [flight, ...others] = flights, fields = flightFields(app, flight, { index: 0, year, change });
  const from = baseName(app, flight.airfieldId) ?? t('order.any'), crew = t(`order.crew.${flight.crew ?? 'players'}`).toLowerCase();
  return [el('div', { class: 'mg-two' }, fields.type, fields.count), fields.tooRecent, !flight.type && note(t('order.main.any')),
    ...withoutAttack(app, order, { year, setFlights }), hasRoles(flight.type) && fields.role,
    section({ id: `${FOLD}.more`, title: t('order.main.more'), open: false, summary: `${from}, ${crew}`,
      body: [fields.base, fields.crew] }),
    flight.crew === 'ai' && others.length > 0 && button({ label: t('order.removeFlight'), icon: 'trash', name: 'order.removeFlight.0',
      onClick: () => setFlights(others) })];
}

/** Every genre has something to attack: an aircraft that cannot do it needs somebody else. */
function withoutAttack(app, order, { year, setFlights }) {
  const tables = loadTables(), { flights } = order;
  if (!lacksAttack(flights, year, tables)) return [];
  return [notice({ title: t('order.noAttack'), text: t('order.noAttack.text') }),
    button({ label: t('order.noAttack.add'), icon: 'plus', name: 'order.noAttack.add', onClick: () =>
      setFlights([...flights, attackFlight(settingOf(app.store?.state, order), tables)]) })];
}

function withoutFlights({ expected, kind }, set) {
  return [note(t('order.noFlights.text')),
    numberField({ label: t('order.expected'), name: 'order.expected', value: expected, min: 1, max: 40, onChange: value =>
      set({ expected: value }) }),
    segmented({ label: t('order.kind'), name: 'order.kind', value: kind, onChange: value => set({ kind: value }),
      options: ['plane', 'helicopter'].map(value => ({ value, label: t(`order.kind.${value}`) })) })];
}
