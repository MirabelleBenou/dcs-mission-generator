/** How the aircraft of a flight are called on the radio, and the numbers on their hulls. */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { note, numberField, section, select, textField } from '../../kit.js';
import { tryTo } from '../run.js';

/** « Enfield11 »: the name, the number of the flight, the place in it. Elsewhere a callsign is a number of its own. */
const RE_FLIGHT = /^(.*?\D)(\d{1,3})[1-9]$/;
const RE_THREE_FIGURES = /^\d{1,3}$/;
const USUAL_FLIGHTS = 9;

const flightOf = ({ callsign }) => {
  const [, name, number] = RE_FLIGHT.exec(callsign ?? '') ?? [];
  return name ? { name, number: Number(number) } : null;
};

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group */
export function callsignSection(app, group) {
  const { units } = group, flight = flightOf(units[0]);
  const called = flight ? `${flight.name} ${flight.number}` : units.map(({ callsign }) => callsign).filter(Boolean).join(', ');
  return section({ id: 'group.callsign', title: t('callsign.title'), open: false,
    summary: [called, t('callsign.onboard.short', { n: units.length, numbers: units.map(({ onboard }) => onboard ?? '–').join(', ') })]
      .filter(Boolean).join(' · '),
    body: () => callsignBody(app, group, flight) });
}

function callsignBody(app, { units, country }, flight) {
  const { items: names } = app.store.run('list_equipment', { type: units[0].type, what: 'callsigns', country });
  const set = (unit, changes, label) => tryTo(app, 'set_unit', { unitId: unit.id, ...changes }, label);
  // the first aircraft names them all: the core gives each its place
  const call = ({ name, number }) => set(units[0], { callsign: `${name}${number}1` }, 'op.callsign');
  const now = flight ?? { name: names[0], number: 1 };
  const perAircraft = (key, value, check) => el('div', { class: 'mg-two' }, ...units.map((unit, i) => textField({ value: value(unit) ?? '',
    label: t(`callsign.${key}`, { n: i + 1 }), name: `callsign.${key}.${i}`, onChange: () => {},
    check: typed => (RE_THREE_FIGURES.test(typed.trim()) ? check(unit, typed.trim()) : t('callsign.figures')) })));
  return [
    names.length > 0 && el('div', { class: 'mg-two' },
      select({ label: t('callsign.name'), name: 'callsign.name', search: true, value: now.name,
        options: [...new Set([now.name, ...names])].map(name => ({ value: name, label: name })), onChange: name =>
          call({ ...now, name }) }),
      numberField({ label: t('callsign.number'), name: 'callsign.number', value: now.number, min: 1,
        max: Math.max(USUAL_FLIGHTS, now.number),
        onChange: number => call({ ...now, number }) })),
    !names.length && perAircraft('own', ({ callsign }) => callsign, (unit, callsign) => set(unit, { callsign }, 'op.callsign')),
    perAircraft('onboard', ({ onboard }) => onboard, (unit, onboard) => set(unit, { onboard }, 'op.onboard')),
    note(t(names.length ? 'callsign.text' : 'callsign.text.numbers')),
  ];
}
