/** What a ship has of its own: its deck, its radio and its beacons, the helicopter that guards it, the wind on its deck. */
import { CALM_KMH, windOnDeck } from '../../core/deck-wind.js';
import { neverStood, placesOnDeck } from '../../core/deck-places.js';
import { hasDeck, shipInfo } from '../../core/hulls.js';
import { modelYear } from '../../core/roles.js';
import { rescueDoes, rescueChoicesFor, rescueOf, rescueTypesFor } from '../../core/rescue.js';
import { RESCUE_LEAST_M } from '../../core/rescue-way.js';
import { shipRadio, usualBeacons } from '../../core/ships.js';
import { roomOnPad } from '../../core/starts.js';
import { loadTables } from '../../core/tables.js';
import { clock, groupById } from '../../core/views.js';
import { lifeDeckOf } from '../../core/deck-room.js';
import { lifeButton } from './life.js';
import { act, tryTo } from './run.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { button, field, note, numberField, section, select, tick } from '../kit.js';
import { typeName } from '../names.js';
import { canPutOnDeck, putOnDeckButton } from '../stand_plan/put_on_deck.js';
import { distanceText } from '../units.js';
import { anyTypeName } from '../words.js';

const LAST = { tacan: 126, icls: 20 };
const ANY = { tacan: { channel: 74, band: 'X', callsign: 'CVN' }, icls: { channel: 1 }, link4: { mhz: 336 }, acls: {} };
const degreesText = deg => `${String(Math.round(deg) % 360).padStart(3, '0')}°`;

/** The ship that the section speaks of: the one in hand, else the first with a deck, else the first. */
function shipOf(app, { units }) {
  const { kind, id } = app.session.selection.get(), tables = loadTables();
  return units.find(unit => kind === 'unit' && unit.id === id) ?? units.find(({ type }) => hasDeck(tables, type)) ?? units[0];
}

/** @param {import('../app.js').App} app @param {import('../../core/views.js').GroupView} group  a group of ships */
export function shipSection(app, group) {
  const tables = loadTables(), ship = shipOf(app, group), radio = shipRadio(app.store.state, ship.id), info = shipInfo(tables, ship.type);
  const set = changes => tryTo(app, 'set_ship', { unitId: ship.id, ...changes }, 'op.ship');
  const summary = [radio.tacan && `TACAN ${radio.tacan.channel}${radio.tacan.band}`, radio.icls && `ICLS ${radio.icls.channel}`]
    .filter(Boolean).join(', ');
  return section({ id: 'group.ship', title: t('ship.title'), summary, body: [
    group.units.length > 1 && note(whichText(ship.name, typeName(tables, 'ship', ship.type))),
    info?.deck && note(placesText(app, ship, info)), info?.deck && neverText(ship),
    radio.towerMhz !== null && numberField({ label: t('ship.tower'), name: 'ship.tower', value: radio.towerMhz, min: 20, max: 400,
      step: 0.5, unit: 'MHz', onChange: frequencyMhz => set({ frequencyMhz }) }),
    ...(info?.planes ? beaconFields(radio, { ...ANY, ...usualBeacons(tables, ship.type) }, set) : []),
    ...rescueFields(app, ship),
    ...windFields(app, group),
    ...deckButtons(app, ship),
  ].filter(Boolean) });
}

/** What makes its deck look lived in: by hand, or in one touch. */
function deckButtons(app, { id, type }) {
  const buttons = [canPutOnDeck(type) && putOnDeckButton(app, id), lifeDeckOf(loadTables(), type) && lifeButton(app, { shipId: id })];
  return buttons.some(Boolean) ? [el('div', { class: 'mg-row' }, ...buttons)] : [];
}

/** « CV-59 Forrestal » once, when the ship bears the name of its type. */
const whichText = (name, type) => (name === type || name.startsWith(`${type} `) ? name : t('ship.which', { name, type }));

/** How many of each sort can still start from its deck, as DCS was seen to put them there. */
function placesText({ store }, { id, type }, { planes, helicopters }) {
  const tables = loadTables(), free = category => {
    const n = roomOnPad({ state: store.state, tables }, id, { category });
    return n > 0 && placesOnDeck(tables, type, category).isAtLeast ? t('ship.places.atLeast', { n }) : String(n);
  };
  return t(planes ? 'ship.places' : 'ship.pad', { n: free('plane'), m: free('helicopter'), planes, helicopters });
}

/** What was tried there, and that DCS never put on it. */
function neverText({ type }) {
  const tables = loadTables(), never = Object.keys(tables.decks.tried[type] ?? {}).filter(one => neverStood(tables, type, one));
  return never.length > 0 && note(t('ship.never', { type: never.map(anyTypeName).join(', ') }));
}

/** Each beacon has its box; its settings show while it is lit. */
function beaconFields(radio, usual, set) {
  const lit = kind => tick({ label: t(`ship.${kind}`), value: Boolean(radio[kind]), name: `ship.${kind}`,
    onChange: on => set({ [kind]: on ? usual[kind] : null }) });
  const channel = kind => radio[kind] && numberField({ label: t('ship.channel'), name: `ship.${kind}.channel`, bare: true,
    value: radio[kind].channel, min: 1, max: LAST[kind], onChange: value => set({ [kind]: { ...radio[kind], channel: value } }) });
  return [
    lit('tacan'), radio.tacan && el('div', { class: 'mg-two' }, channel('tacan'), callsignField(radio.tacan, set)),
    lit('icls'), channel('icls'),
    lit('link4'), radio.link4 && numberField({ label: t('ship.link4.mhz'), name: 'ship.link4.mhz', bare: true, value: radio.link4.mhz,
      min: 225, max: 400, unit: 'MHz', onChange: mhz => set({ link4: { mhz } }) }),
    lit('acls'),
  ];
}

function callsignField(tacan, set) {
  const control = el('input', { type: 'text', name: 'ship.tacan.callsign', maxlength: '5', autocomplete: 'off' });
  control.value = tacan.callsign ?? '';
  const shown = field({ label: t('ship.callsign'), control });
  control.addEventListener('change', () => shown.refuse(set({ tacan: { ...tacan, callsign: control.value.trim().toUpperCase() } })));
  return shown;
}

/** Where it flies, and that it comes too near when it does. */
function rescueTexts({ way, leastM, mostM }) {
  const least = distanceText(leastM ?? 0), help = t(`ship.rescue.help.${way}`, { least, most: distanceText(mostM ?? 0) });
  return [help, leastM < RESCUE_LEAST_M && t('ship.rescue.tight', { least })].filter(Boolean);
}

/** « Hélicoptère de secours », and which one when the country has several. */
function rescueFields(app, { id: unitId }) {
  const { state } = app.store, tables = loadTables(), guard = rescueOf(state, unitId);
  const usual = rescueTypesFor(state, tables, unitId), every = rescueChoicesFor(state, tables, unitId);
  if (!every.length && guard === null) return [note(t('ship.rescue.none'))];
  const type = guard === null ? usual[0] ?? every[0] : groupById(state, guard).units[0].type;
  const named = value => typeName(tables, 'helicopter', value);
  const why = value => t('order.ship.why.since', { from: modelYear(tables, value) });
  const year = Number(clock(state).date.slice(0, 4));
  const since = value => t('order.ship.dated', { ship: named(value), why: why(value) });
  const some = (key, options) => options.length > 0 && { group: t(key), options };
  const later = every.filter(value => !usual.includes(value));
  const isEarly = guard !== null && modelYear(tables, type) > year;
  const lists = [some('order.helicopters', usual.map(value => ({ value, label: named(value) }))),
    some('order.type.others', later.map(value => ({ value, label: since(value) })))].filter(Boolean);
  return [
    tick({ label: t('ship.rescue'), value: guard !== null, name: 'ship.rescue',
      onChange: on => act(app, 'set_rescue', { unitId, on, ...(on && { type }), name: t('ship.rescue.name') }, 'op.rescue') }),
    guard !== null && every.length > 1 && select({ label: t('ship.rescue.type'), name: 'ship.rescue.type', value: type,
      options: [...(every.includes(type) ? [] : [{ value: type, label: named(type) }]), ...lists],
      onChange: value => tryTo(app, 'set_rescue', { unitId, on: true, type: value, name: groupById(state, guard).name }, 'op.rescue') }),
    isEarly && note(t('aircraft.dated', { type: named(type), why: why(type), year: String(year) })),
    ...(guard === null ? [] : rescueTexts(rescueDoes({ state, tables: loadTables() }, unitId)).map(text => note(text))),
  ].filter(Boolean);
}

/** The wind is in knots, as under « Réglages », and the speeds that add up with it are too. */
const knotsText = kmh => `${Math.round(kmh / 1.852)}\u00a0kt`;

/** The wind on the deck, and what puts the ship into it. */
function windFields(app, group) {
  const now = windOnDeck(app.store.state, group);
  if (!now) return [note(t('ship.wind.dynamic'))];
  const { headingDeg, speedKmh, wind, alongKmh, acrossKmh, isIntoWind } = now, across = Math.abs(acrossKmh);
  const side = across < 2 ? '' : t(acrossKmh > 0 ? 'ship.wind.right' : 'ship.wind.left', { speed: knotsText(across) });
  return [
    note(t(wind.speedKmh < CALM_KMH ? 'ship.wind.calm' : 'ship.wind', { heading: degreesText(headingDeg), speed: knotsText(speedKmh),
      from: degreesText(wind.fromDeg),
      wind: knotsText(wind.speedKmh), along: knotsText(alongKmh) }) + side),
    button({ label: t(isIntoWind ? 'ship.wind.again' : 'ship.wind.turn'), icon: 'settings', name: 'ship.wind',
      onClick: () => act(app, 'turn_into_wind', { groupId: group.id }, 'op.intoWind') }),
  ];
}
