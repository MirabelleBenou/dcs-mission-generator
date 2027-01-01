/**
 * What another draw changes that nobody asked for: a base, an aircraft, the defences. Read from the two missions, and never from what was
 * asked, so that nothing of it goes by in silence. The texts are in the language of the moment. No DOM.
 */
import { distance } from '../../core/geo.js';
import { groups } from '../../core/views.js';
import { t } from '../i18n.js';
import { isDrawn } from '../panels/asked.js';
import { baseTitle } from '../names.js';
import { groupTitle, objectiveOf } from '../titles.js';
import { distanceText } from '../units.js';
import { composition, listText } from '../words.js';
import { baseNameOf } from './summary.js';
import { fromBase } from './wording.js';

const MOVED_M = 1000;

/**
 * @param {object} before @param {object} after  two states @param {{ tables: object }} env
 * @returns {string[]}  nothing when there was no draw before
 */
export function sinceLast(before, after, { tables }) {
  if (before === after || !before.meta.generator?.summary || !after.meta.generator?.summary) return [];
  const [was, is] = [before, after].map((state) => partsOf(state, tables)), moved = objectiveMoved(before, after);
  return [...moved.texts, ...is.flights.flatMap((flight) => flightChanged(was.flights.find(({ slot }) => slot === flight.slot), flight)),
    ...was.flights.filter(({ slot }) => !is.flights.some((one) => one.slot === slot))
      .map(({ made }) => t('assistant.since.noFlight', { flight: made })),
    ...sitesChanged(was.sites, is.sites, moved.isMoved)];
}

/** The flights by their place in the order, and the sites on the ground by what they are. */
function partsOf(state, tables) {
  const drawn = groups(state).filter(isDrawn), goal = objectiveOf(state)?.ref;
  const flights = drawn.filter(({ meta }) => meta.role === 'flight')
    .map((group) => ({ slot: group.meta.slot, made: composition(group), base: baseNameOf(state, tables, group) ?? null }));
  const main = drawn.filter(({ id, name, meta, category }) => meta.role !== 'flight' && category !== 'static' && name === meta.site
    && !(goal?.kind === 'group' && goal.id === id));
  return { flights, sites: main.map((group) => ({ title: groupTitle(group), made: composition(group), x: group.x, y: group.y })) };
}

function objectiveMoved(before, after) {
  const [was, is] = [before, after].map(objectiveOf);
  if (!was || !is) return { isMoved: false, texts: [] };
  const metres = distance(was, is), isOther = was.title !== is.title, isMoved = metres > MOVED_M;
  const texts = [isOther && t('assistant.since.objective', { was: was.title, now: is.title }),
    isMoved && t('assistant.since.objectiveMoved', { distance: distanceText(metres) })];
  return { isMoved, texts: texts.filter(Boolean) };
}

function flightChanged(was, { made, base }) {
  if (!was) return [t('assistant.since.newFlight', { flight: made })];
  const isOther = was.base !== base && was.base && base;
  return [was.made !== made && t('assistant.since.aircraft', { was: was.made, now: made }),
    isOther && t('assistant.since.base', { flight: made, from: fromBase(baseTitle(base)), was: fromBase(baseTitle(was.base)) })]
    .filter(Boolean);
}

/** By what they are: a site that is there again counts as the same one, wherever the draw puts it. */
function sitesChanged(was, is, isAllMoved) {
  const left = [...was], fresh = [], moved = [];
  for (const site of is) {
    const same = left.filter(({ title }) => title === site.title).sort((a, b) => distance(a, site) - distance(b, site))[0];
    if (same) left.splice(left.indexOf(same), 1);
    if (!same) fresh.push(site);
    else if (distance(same, site) > MOVED_M) moved.push(site);
  }
  const named = (sites) => listText(sites.map(({ title, made }) => `${title} (${made})`));
  return [left.length && t('assistant.since.gone', { groups: named(left) }),
    fresh.length && t('assistant.since.new', { groups: named(fresh) }),
    moved.length && !isAllMoved && t('assistant.since.moved', { groups: listText(moved.map(({ title }) => title)) })].filter(Boolean);
}
