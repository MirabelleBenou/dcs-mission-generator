/** The carriers of a side, for its briefing alone: where each is as the mission starts, where it goes, how one finds it. */
import { shipInfo } from '../core/hulls.js';
import { isRescue, rescueDoes, rescueOf } from '../core/rescue.js';
import { shipRadio } from '../core/ships.js';
import { headingTo } from '../core/geo.js';
import { modelOf } from './things.js';

const KNOT_KMH = 1.852;
const MOST = 3;

/**
 * @param {{ state: object, tables: object }} context
 * @param {import('../core/views.js').GroupView[]} all
 * @param {(point: { x: number, y: number }) => object} placeOf  where it is, in the words of the briefing: to the metre, it is ours
 * @returns {{ name: string, kind: string, place: object, headingDeg: number, knots: number, radio: object,
 *   rescue: { aircraft: string, way: 'beside' | 'circles' | 'own', isOnDeck: boolean } | null }[]}
 */
export function carriersOf({ state, tables }, all, side, placeOf) {
  const ours = all.filter((group) => group.category === 'ship' && group.side === side && !group.dead);
  const isCarrier = ({ type }) => shipInfo(tables, type)?.planes > 0;
  const carriers = ours.flatMap((group) => group.units.filter(isCarrier).map((unit) => ({ group, unit })));
  return carriers.slice(0, MOST).map(({ group, unit }) => {
    const [start, next] = group.route,
      guard = all.find(({ id }) => id === rescueOf(state, unit.id));
    return {
      name: unit.name.trim(),
      kind: kindOf(shipInfo(tables, unit.type)),
      place: placeOf({ x: unit.x, y: unit.y }),
      headingDeg: next ? headingTo(start, next) : unit.headingDeg,
      knots: next ? Math.round(next.speedKmh / KNOT_KMH) : 0,
      radio: shipRadio(state, unit.id),
      rescue: guard ? { aircraft: modelOf(tables, guard.units[0].type), ...rescueDoes({ state, tables }, unit.id) } : null,
    };
  });
}

/** What the briefing calls a ship: by its family, and among the amphibious ones by its flat deck. */
function kindOf({ family, deck }) {
  if (family === 'aircraftCarrier') return 'carrier';
  if (family !== 'amphibious') return 'other';
  return deck === 'flat' ? 'helicopters' : 'amphibious';
}

/** The helicopter that guards a ship is told with its ship. */
export const withoutGuards = (all) => all.filter((group) => !isRescue(group));

/** Where each one is, and who picks up those who fall in the sea. */
export function carrierLines({ carriers = [] }, words) {
  return carriers.flatMap(({ name, kind, place, headingDeg, knots, rescue }, i) => {
    const at = place.mgrs ? words.say('at', { mgrs: place.mgrs }) : '',
      moves = knots > 0 ? 'sails' : 'waits',
      key = `situation.carrier.${i + 1}`,
      sort = words.say(`ship.kind.${kind}`);
    return [
      [key, words.say(`situation.carrier.${moves}`, { kind: sort, name, at, heading: words.heading(headingDeg), knots })],
      ...(rescue ? [[`${key}.rescue`, rescueText(words, name, rescue)]] : []),
    ];
  });
}

const rescueText = (words, name, { aircraft, way, isOnDeck }) => [
  words.say(`situation.carrier.rescue.${way}`, { name, aircraft }), isOnDeck && words.say('situation.carrier.rescue.deck'),
].filter(Boolean).join(' ');

/** Its frequency and its beacons, in one line. */
export const carrierFrequencies = ({ carriers = [] }, words) =>
  carriers.flatMap(({ name, radio: { towerMhz, tacan, icls, link4, acls } }, i) => {
    const parts = [
      towerMhz !== null && `${words.number(towerMhz, 3)} MHz`,
      tacan && `TACAN ${[`${tacan.channel}${tacan.band}`, tacan.callsign].filter(Boolean).join(' ')}`,
      icls && `ICLS ${icls.channel}`,
      link4 && `Link 4 ${words.number(link4.mhz, 1)} MHz`,
      acls && 'ACLS',
    ].filter(Boolean);
    return parts.length ? [[`frequencies.carrier.${i + 1}`, words.say('frequencies.carrier', { name, list: parts.join(', ') })]] : [];
  });
