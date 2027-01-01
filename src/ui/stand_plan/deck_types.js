/** The list of what can be put on a deck: what is usual aboard first, then the gear, the men, and every other aircraft. */
import { t } from '../i18n.js';
import { anyTypeName } from '../words.js';
import { deckHands, usualAboard } from './on_deck.js';

const byLabel = (a, b) => a.label.localeCompare(b.label);

/**
 * @param {{ state: object, tables: object }} ctx @param {import('../../core/views.js').UnitView} ship
 * @returns {{ group: string, options: { value: string, label: string }[] }[]}  a man has his colour after his type
 */
export function aircraftGroups(ctx, ship) {
  const { aircraft, statics } = ctx.tables, usual = usualAboard(ctx, ship), hands = deckHands(ctx.tables, ship.type);
  const optionOf = (type) => ({ value: type, label: anyTypeName(type) }), isMan = ({ type }) => statics.types[type].role === 'crew';
  const rest = Object.keys(aircraft.types).filter((type) => !usual.includes(type));
  const some = [['usual', usual.map(optionOf)], ['gear', hands.filter((one) => !isMan(one)).map(({ type }) => optionOf(type))],
    ['men', hands.filter(isMan).map(({ type, livery }) => (livery
      ? { value: `${type}|${livery}`, label: `${anyTypeName(type)}, ${t(`onDeck.colour.${livery}`)}` } : optionOf(type)))],
    ['helicopters', rest.filter((type) => aircraft.types[type].helicopter).map(optionOf).sort(byLabel)],
    ['planes', rest.filter((type) => !aircraft.types[type].helicopter).map(optionOf).sort(byLabel)]];
  return some.filter(([, options]) => options.length).map(([name, options]) => ({ group: t(`onDeck.${name}`), options }));
}
