/** Where a place is, as a briefing says it: from the nearest town, and by its square. */
import { distance, headingTo } from '../core/geo.js';

const AT_PLACE_M = 1500;
const AROUND_PLACE_M = 10000;
const NAMED_WITHIN_M = 60000;

export const atOf = (words, { mgrs }) => (mgrs ? words.say('at', { mgrs }) : '');

/** « à 12 km au sud-est de Homs »: from the nearest town, then an airfield of ours, then the base of a flight. */
export function whereOf({ intel, landmarks, bases, flights }, words, place) {
  const starts = flights.filter((f) => f.base && f.route.length).map((f) => ({ name: f.base.name, ...pick(f.route[0]) })),
    nearest = [landmarks, bases, starts].map((list) => nearestOf(list, place)).find(Boolean);
  if (!nearest) return place.mgrs && intel !== 'none' ? words.say('place.mgrs', { mgrs: place.mgrs }) : '';
  const name = (words.lang === 'fr' && nearest.nameFr) || nearest.name,
    away = distance(nearest, place);
  if (intel === 'none' && away < AROUND_PLACE_M) return words.say('place.around', { ofPlace: words.of(name) });
  if (away < AT_PLACE_M) return words.say('place.at', { atPlace: words.at(name) });
  const [key, step] = intel === 'none' ? ['place.about', 5000] : ['place.near', 1000],
    towards = words.towards(headingTo(nearest, place));
  return words.say(key, { distance: words.distance(Math.round(away / step) * step), towards, ofPlace: words.of(name) });
}

const pick = ({ x, y }) => ({ x, y });

export function nearestOf(list, place) {
  const near = list.filter((p) => distance(p, place) < NAMED_WITHIN_M);
  return near.length ? near.reduce((a, b) => (distance(b, place) < distance(a, place) ? b : a)) : null;
}
