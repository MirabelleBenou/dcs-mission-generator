/** The objective, the threats and the friends as a layer of the map, for the Route Planner and Mission Map: `dcs-layers-v1`. */
import { labelIn } from './systems.js';
import { Refusal } from '../core/refusal.js';
import { idOf } from './dice.js';
import { layersFor } from './f10.js';
import { pictureOf } from './picture.js';
import { supportItem } from './support.js';
import { hasProjection, toLatLon } from './projection.js';
import { symbolOf } from './things.js';
import { membersText, theObjective } from './briefing.js';
import { wordsFor } from './words.js';

const FORMAT = 'dcs-layers-v1';
const M_PER_NM = 1852;
const RED = '#c8102e';
/** The symbols of the three kinds of system to which Mission Plan ties a range. */
const SYMBOL_OF_KIND = { site: 'samSite', shoulder: 'samSite', guns: 'guns', radar: 'earlyWarning', ship: 'samSite' };

/** Refuses a map without a projection: nothing there has a latitude. */
export function requireProjection(theatre) {
  if (!hasProjection(theatre)) throw new Refusal('NO_PROJECTION', { theatre });
}

/** Latitude and longitude to the seventh digit, as Mission Plan keeps them: a centimetre. */
export function latLonOf(theatre, point) {
  const round = (deg) => Math.round(deg * 1e7) / 1e7,
    { lat, lon } = toLatLon(theatre, point);
  return { lat: round(lat), lon: round(lon) };
}

/**
 * @param {import('../core/state.js').State} state
 * @param {{ lang?: 'fr' | 'en', seed?: string } & import('./picture.js').PictureOptions} [options]  the layers that were drawn by hand for
 *   this side follow ours, as they are
 * @returns {{ file: object, warnings: import('./picture.js').Warning[] }}
 */
export function exportLayers(state, { lang = 'fr', seed = '', ...options } = {}) {
  requireProjection(state.theatre);
  const { picture, warnings } = pictureOf(state, options),
    layer = layerOf(picture, wordsFor(picture, lang), seed, { kind: 'combatflite', file: 'Mission Generator' });
  return { file: { format: FORMAT, layers: [layer, ...layersFor(state, picture.side)] }, warnings };
}

/** The same layer, as the work file keeps it: `drawn`, so that it can be changed in the Route Planner. */
export const layersKey = (state, picture, words, seed) => ({
  format: FORMAT,
  layers: [layerOf(picture, words, seed, { kind: 'drawn', file: '' }), ...layersFor(state, picture.side)],
});

function layerOf(picture, words, seed, source) {
  const { theatre, objective, story, threats, seen } = picture,
    friends = [...(story?.troops ? [story.troops] : []), ...picture.friends];
  const items = [
    ...(objective ? objectiveItems(words, objective) : []),
    ...threats.flatMap(({ system, places }) => places.map((place) => threatItem(words, system, place))),
    ...seen.flatMap((group) => groupItem('H', words, group)),
    ...friends.flatMap((group) => groupItem('F', words, group)),
  ];
  const circuits = picture.support.map((one) => supportItem(one, picture.side, (place) => latLonOf(theatre, place)));
  return {
    id: idOf(seed, 'layer'),
    name: words.text('lines', 'work.layer'),
    visible: true,
    source,
    items: [...items.map(({ place, ...item }) => ({ ...item, ...latLonOf(theatre, place) })), ...circuits]
      .map((item, i) => ({ id: idOf(seed, `item ${i}`), ...item })),
  };
}

const symbol = (side, thing, name, place, more) => ({
  type: 'symbol',
  name,
  place,
  sidc: `${symbolOf(thing)[0] === 'C' ? 'G' : 'S'}${side}${symbolOf(thing)}`.padEnd(15, '-'),
  style: 'fill',
  size: 'm',
  formation: '',
  ...more,
});

/** Mission Plan knows no ship among its systems: that one is a symbol with its name. */
const threatItem = (words, system, place) => symbol('H', SYMBOL_OF_KIND[system.kind], labelIn(system, words.lang), place,
  system.kind === 'ship' ? {} : { threat: system.id });

/** The marker, the circle that it is in when its place is not exact, and what defends it. */
function objectiveItems(words, objective) {
  const { place, radiusM, defences } = objective,
    name = words.text('lines', 'work.marker'),
    note = theObjective(words, objective);
  const circle = { type: 'circle', name, place, radiusNm: radiusM / M_PER_NM, color: RED, filled: false, lineWidth: 2, dash: 'dash' },
    marker = { type: 'point', name, place, kind: 'target', note, color: RED };
  return [
    ...(radiusM ? [{ ...circle, showName: true }] : []),
    ...(radiusM > 1000 ? [] : [marker]),
    ...defences.map((system) => threatItem(words, system, place)),
  ];
}

/** A group with a symbol of its own; the buildings of the enemy have none in Mission Plan, and a town of them would hide the map. */
function groupItem(side, words, group) {
  if (!symbolOf(group.thing)) return [];
  return [symbol(side, group.thing, words.typeset(membersText(words, group)), group.place)];
}
