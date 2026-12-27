/** A weather that DCS makes: its lows and its highs, as a list and on a small chart. */
import { loadTables } from '../../../core/tables.js';
import { distance, headingTo, offset } from '../../../core/geo.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, note, numberField, select } from '../../kit.js';
import { chartOf } from './chart.js';

const KM = 1000,
  EIGHTH = 45;
/** Nearer than this, a centre is over the map and has no direction. */
const HERE_M = 100 * KM;
const USUAL_M = 500 * KM;
const MOST = 10;
const NORTH_WEST = 315;

/** The middle of the map: distances and directions are said from there. */
const middleOf = ({ theatre }) => loadTables().theatres.theatres[theatre]?.view ?? { x: 0, y: 0 };

/** One low to the north-west: from there the weather comes in, in the middle latitudes. */
export const firstCentre = state => ({ kind: 'low', pos: rounded(offset(middleOf(state), NORTH_WEST, USUAL_M)) });

const rounded = ({ x, y }) => ({ x: Math.round(x / 100) * 100, y: Math.round(y / 100) * 100 });

/** How a centre is said: `{ awayM, toward }`, `toward` from 0 for the north to 7 for the north-west, or `here`. */
function placeOf(middle, centre) {
  const awayM = distance(middle, centre);
  return { awayM, toward: awayM < HERE_M ? 'here' : String(Math.round(headingTo(middle, centre) / EIGHTH) % 8) };
}

const towardText = toward => t(toward === 'here' ? 'weather.here' : `weather.toward.${toward}`);

/**
 * @param {import('../../app.js').App} app
 * @param {import('../../../core/weather.js').Weather} now
 * @param {(input: Object) => string} set
 */
export function centreFields({ store: { state }, terrain }, { centres }, set) {
  const middle = middleOf(state);
  const write = next => set({ mode: 'dynamic', centres: next.map(({ x, y, ...rest }) => ({ pos: { x, y }, ...rest })) });
  const change = (i, changes) => write(centres.with(i, { ...centres[i], ...changes }));
  const names = centres.map((centre, i) => {
    const { awayM, toward } = placeOf(middle, centre), kind = t(`weather.centre.${centre.kind}`);
    return t(toward === 'here' ? 'weather.centre.nameHere' : 'weather.centre.name',
      { kind, number: i + 1, km: Math.round(awayM / KM), toward: towardText(toward) });
  });
  return [
    el('p', { class: 'mg-label' }, t('weather.centres')),
    chartOf({ centres, names, middle, bounds: terrain?.bounds, onMove: (i, point) => change(i, rounded(point)) }),
    ...centres.map((centre, i) => centreBox({ centre, i, middle, name: names[i], change: changes => change(i, changes),
      remove: centres.length > 1 && (() => write(centres.toSpliced(i, 1))) })),
    centres.length < MOST && button({ label: t('weather.addCentre'), icon: 'plus', name: 'weather.addCentre',
      onClick: () => write([...centres, nextCentre(middle, centres)]) }),
    note(t('weather.dynamic.text')),
  ].filter(Boolean);
}

/** A high after a low and a low after a high, further round. A file may have a dynamic weather without any centre. */
function nextCentre(middle, centres) {
  const kind = centres.at(-1)?.kind === 'low' ? 'high' : 'low', n = centres.length;
  return { kind, ...rounded(offset(middle, (NORTH_WEST + 3 * EIGHTH * n) % 360, USUAL_M * 2)) };
}

function centreBox({ centre, i, middle, name, change, remove }) {
  const { awayM, toward } = placeOf(middle, centre);
  const go = (to, away) => change(rounded(to === 'here' ? middle : offset(middle, Number(to) * EIGHTH, away)));
  const cell = ({ key, value, min, max, unit, onChange }) => numberField({ label: t(`weather.centre.${key}`), name: `centre.${i}.${key}`,
    bare: true, value: Math.round(value), min, max, unit, onChange });
  const list = ({ key, value, options, onChange }) => select({ label: `${name}, ${t(`weather.centre.${key}`)}`, hideLabel: true,
    name: `centre.${i}.${key}`, value, options, onChange });
  return el('div', { class: 'mg-box mg-centre-box', role: 'group', 'aria-label': name },
    el('div', { class: 'mg-centre-line' },
      list({ key: 'kind', value: centre.kind, onChange: kind => change({ kind }),
        options: ['low', 'high'].map(value => ({ value, label: t(`weather.centre.${value}`) })) }),
      list({ key: 'toward', value: toward, onChange: to => go(to, Math.max(awayM, USUAL_M)),
        options: ['here', ...Array.from({ length: 8 }, (_, k) => String(k))].map(value => ({ value, label: towardText(value) })) }),
      button({ label: t('weather.removeCentre', { name }), icon: 'close', iconOnly: true, quiet: true, disabled: !remove,
        name: `centre.${i}.remove`, onClick: remove || undefined })),
    el('div', { class: 'mg-three' },
      cell({ key: 'away', value: awayM / KM, min: 0, max: 5000, unit: 'km',
        onChange: km => change(rounded(offset(middle, headingTo(middle, centre), km * KM))) }),
      cell({ key: 'force', value: centre.hpa, min: 1, max: 100, unit: 'hPa', onChange: hpa => change({ hpa }) }),
      cell({ key: 'reach', value: centre.radiusM / KM, min: 50, max: 5000, unit: 'km', onChange: km => change({ radiusM: km * KM }) })));
}
