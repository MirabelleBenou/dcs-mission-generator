/**
 * « Base » on the card of a flight: an airfield, a ship of the mission or one that the draw puts at sea, a pad. A card holds one of them,
 * `airfieldId` (under zero for a ship of the mission), `ship` or `padId`; without any, the draw chooses.
 * @typedef {{ template: string, alone?: true, rescue?: true }} Wish  the ship that the draw puts: a flotilla, or its first ship alone
 */
import { placesOnDeck } from '../../core/deck-places.js';
import { shipInfo } from '../../core/hulls.js';
import { isRunwayUnknown, shortRunwayM } from '../../core/runways.js';
import { loadTables } from '../../core/tables.js';
import { groups } from '../../core/views.js';
import { canUse, decksIn } from '../../engine/decks.js';
import { fleetsOf, othersOf, whyOther } from '../../engine/fleet.js';
import { loneShip } from '../../engine/lone_ships.js';
import { isPad } from '../../engine/pads.js';
import { deckText } from '../bases.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { note, select, tick } from '../kit.js';
import { baseOption, baseTitle, localName } from '../names.js';
import { groupTitle } from '../titles.js';
import { distanceText } from '../units.js';
import { anyTypeName } from '../words.js';
import { redrawnIn } from './asked.js';

const FLEET = 'fleet', PAD = 'pad', ALONE = 'alone';
const MOST_SEA_KM = { helicopter: [20, 80], plane: [80, 250] };

const categoryOf = type => (loadTables().aircraft.types[type]?.helicopter ? 'helicopter' : 'plane');
const groupsOf = app => (app.store ? groups(app.store.state) : []);

/** The ships of the mission that stay when it is drawn again. */
function decksOf(app) {
  const all = groupsOf(app), goes = app.store ? redrawnIn(app.store.state) : () => false;
  return decksIn(all.filter(group => !goes(group)), loadTables());
}
const padsOf = app => groupsOf(app).filter(isPad).map(group => ({ id: group.units.find(({ kind }) => kind === 'Heliports').id, group }));

/** What the base of a card is called; undefined when the draw chooses it, or when it is not there any more. */
export function baseNameOf(app, { airfieldId, padId, ship }) {
  if (ship) return wishName(templateOf(loadTables(), ship.template), ship.alone || ship.template.startsWith('ship:'), null);
  if (padId) return groupTitleOf(padsOf(app).find(({ id }) => id === padId));
  const found = (airfieldId < 0 ? decksIn(groupsOf(app), loadTables()) : app.terrain?.airfields ?? []).find(({ id }) => id === airfieldId);
  return found && baseTitle(found.name);
}
const groupTitleOf = pad => pad && groupTitle(pad.group);

/**
 * « Groupe amphibie américain (LHA-1 Tarawa) », « LHA-1 Tarawa, seul », and with a reason « LHA-1 Tarawa, seul (depuis 1976) ».
 * @param {string | null} lead  its ship of that year
 */
function wishName(template, isAlone, lead, why = '') {
  if (!template) return undefined;
  const ship = localName(shipInfo(loadTables(), lead ?? template.layouts[0].units[0][1]).name);
  // a ship that has no group is alone, not the first one of a group
  if (isAlone && !lead && !template.lone) return t('order.ship.aloneOf', { fleet: localName(template.name) });
  if (isAlone) return why ? t('order.ship.dated', { ship: t('order.ship.alone', { ship }), why }) : t('order.ship.alone', { ship });
  return lead ? t('order.ship.fleet', { fleet: localName(template.name), ship: [ship, why].filter(Boolean).join(', ') })
    : localName(template.name);
}

/** What a value of the list gives to the card: one of the three, and none of the others. */
export function chosenBase(value, rescue = true) {
  const [kind, id, alone] = value.split(' '), none = { airfieldId: null, padId: undefined, ship: undefined };
  if (kind === FLEET) return { ...none, ship: { template: id, ...(alone && { alone: true }), ...(rescue && { rescue: true }) } };
  return kind === PAD ? { ...none, padId: Number(id) } : { ...none, airfieldId: Number(value) || null };
}
const valueOf = ({ airfieldId, padId, ship }) => (ship ? [FLEET, ship.template, ship.alone && ALONE].filter(Boolean).join(' ')
  : padId ? `${PAD} ${padId}` : String(airfieldId ?? ''));
const kindOf = value => (value.startsWith(FLEET) || Number(value) < 0 ? 'deck' : value.startsWith(PAD) ? 'pad' : 'field');

/**
 * The name of an airfield, and its runway when that is short for this type: the user may still have it. One that is not on the map that was
 * read cannot be chosen: nobody knows what is around its stands.
 */
function fieldOption(airfield, type) {
  if (airfield.isUnseen) return { value: String(airfield.id), label: t('base.unseen', { base: airfield.name }), disabled: true };
  const flight = type && { type, category: categoryOf(type) }, lengthM = flight && shortRunwayM(airfield, flight, loadTables());
  const { label, ...rest } = baseOption(String(airfield.id), airfield.name);
  if (flight && isRunwayUnknown(airfield, flight)) return { ...rest, label: t('base.noRunway', { base: label }) };
  return { ...rest, label: lengthM ? t('base.runway', { base: label, length: distanceText(lengthM), type: anyTypeName(type) }) : label };
}

/** A ship of the mission, with the places that are left: one that has too few for the flight is shown, and cannot be chosen. */
function deckOption(app, { id, unitId, name, type: ship }, type, count) {
  if (!type) return { value: String(id), label: name };
  const category = categoryOf(type), { most, isAtLeast } = placesOnDeck(loadTables(), ship, category), goes = redrawnIn(app.store.state);
  const aboard = groupsOf(app).filter(group => group.category === category && group.route[0]?.padUnitId === unitId && !goes(group))
    .reduce((sum, { units }) => sum + units.length, 0);
  const places = Math.max(0, most - aboard);
  return { value: String(id), label: deckText({ name, places, isAtLeast }, count), disabled: places < count };
}

const fleetValue = ({ id }, isAlone) => [FLEET, id, isAlone && ALONE].filter(Boolean).join(' ');

/** The ships of the year and of the side that the draw can put; those that do not take this aircraft are greyed, and say it. */
function fleetOptions(setting, type) {
  const flight = type ? { type, category: categoryOf(type) } : null;
  // a ship that has no group is only offered alone
  return fleetsOf(setting, flight, loadTables()).filter(({ lead }) => lead).flatMap(({ template, lead, why }) => (
    template.lone ? [true] : [true, false]).map(isAlone => {
    const label = wishName(template, isAlone, lead);
    return { value: fleetValue(template, isAlone), disabled: Boolean(why),
      label: why ? t('order.ship.not', { ship: label, why: t('order.ship.refuses', { type: anyTypeName(why.params.type) }) }) : label };
  }));
}

/** « depuis 1991 », « aucun pays du camp ne l’a »: why the draw does not take this ship by itself; empty when nothing is true of it. */
function otherReason({ template, lead }, setting) {
  return whyOther({ template, lead }, setting, loadTables()).map(({ code, from, until }) => {
    if (code !== 'years') return t(`order.ship.why.${code}`);
    return setting.year < from ? t('order.ship.why.since', { from }) : t('order.ship.why.until', { until });
  }).join(', ');
}

/** The other ships, each with why it is one: their author may have them all the same. */
function otherOptions(setting, type) {
  const tables = loadTables(), flight = type ? { type, category: categoryOf(type) } : null;
  return othersOf(setting, flight, tables).map(({ template, lead }) => {
    const isAlone = Boolean(template.lone), why = otherReason({ template, lead }, setting);
    return { value: fleetValue(template, isAlone), why, label: wishName(template, isAlone, lead, why) };
  });
}
const templateOf = (tables, id) => tables.flotillas.templates.find(one => one.id === id) ?? loneShip(tables, id);

/**
 * The field of a card.
 * @param {import('../app.js').App} app
 * @param {import('./cards.js').Card} card
 * @param {{ index: number, setting: import('./cast.js').Setting, change: (changes: Object) => void }} options
 */
export function baseField(app, card, { index, setting, change }) {
  const { type, count, ship } = card, tables = loadTables(), isRotor = type && categoryOf(type) === 'helicopter';
  const byLabel = (a, b) => a.label.localeCompare(b.label), some = (key, options) => options.length > 0 && { group: t(key), options };
  const fields = (app.terrain?.airfields ?? []).filter(({ stands }) => stands.length)
    .map(airfield => fieldOption(airfield, type)).sort(byLabel);
  const takes = deck => !type || canUse(deck, { type, category: categoryOf(type) }, tables);
  const decks = decksOf(app).filter(deck => deck.side === setting.side && takes(deck))
    .map(deck => deckOption(app, deck, type, count)).sort(byLabel);
  const pads = isRotor ? padsOf(app).filter(({ group }) => group.side === setting.side)
    .map(({ id, group }) => ({ value: `${PAD} ${id}`, label: groupTitle(group) })).sort(byLabel) : [];
  // the draw puts no ship where there is no sea: one that the card still asks for shows as gone
  const isAtSea = !app.terrain?.isLandlocked;
  const value = valueOf(card), others = isAtSea ? otherOptions(setting, type) : [], chosen = others.find(one => one.value === value);
  const fleets = isAtSea ? fleetOptions(setting, type) : [];
  const rest = others.map(({ why, ...one }) => one);
  const lists = [some('order.base.fields', fields), some('order.base.decks', decks),
    some('order.base.fleets', fleets), some('order.base.otherFleets', rest), some('order.base.pads', pads)]
    .filter(Boolean);
  const isThere = !value || lists.some(({ options }) => options.some(one => one.value === value));
  const lost = isThere ? [] : [{ value, label: t('order.base.lost', { base: baseNameOf(app, card) ?? '?' }) }];
  const element = select({ label: t('order.base'), name: `order.base.${index}`, search: true, value,
    categories: { key: 'bases', list: ['field', 'deck', 'pad'].map(id => ({ id, label: t(`cats.bases.${id}`) })), of: kindOf },
    options: [{ value: '', label: t('order.any') }, ...lost, ...lists],
    onChange: next => change(chosenBase(next, ship ? Boolean(ship.rescue) : true)) });
  if (!ship || !isAtSea) return element;
  const [least, most] = MOST_SEA_KM[isRotor ? 'helicopter' : 'plane'].map(km => distanceText(km * 1000));
  return el('div', { class: 'mg-shipbase' }, element,
    tick({ label: t('ship.rescue'), name: `order.rescue.${index}`, value: Boolean(ship.rescue),
      onChange: on => change(chosenBase(value, on)) }),
    chosen?.why && note(t('order.ship.other', { why: chosen.why })), note(t('order.ship.text', { least, most })));
}
