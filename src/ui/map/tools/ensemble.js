/**
 * An ensemble in hand: a touch shows where it would stand, with each of its units; it is moved, turned, and put only once it is told to be.
 * It is the tool of the templates that holds it: its options are those of `template`, with `spot`, its place, and `country`.
 */
import { headingTo, normalDeg } from '../../../core/geo.js';
import { clock } from '../../../core/views.js';
import { closestRoom, onRoad } from '../../../engine/ensembles.js';
import { loadTables } from '../../../core/tables.js';
import { countriesFor, ensembleFrom, givenFor, isEnsembleTemplate, laidAt, laidTexts } from '../../ensembles.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, message, numberField, select } from '../../kit.js';
import { localName } from '../../names.js';
import { groundText, refusalText } from '../../refusals.js';
import { templateById } from '../../panels/templates/shelf.js';
import { isInSight, language, map, showOnMap } from '../../rp.js';
import { wayText } from '../../units.js';
import { facing } from '../facing.js';
import { inARowButton, setOption, sideField, tapText } from '../place.js';

const ROAD_WITHIN_M = 1000;                    // a checkpoint goes to the closest road, when there is one that near
const STEP_DEG = 5;

const START = { side: 'red', level: 'normal', spot: null, country: null };
const optionsOf = ({ session }) => ({ ...START, ...session.tool.get().options });
/** The country that was chosen, as long as it is one of this side; else the first of the side. */
const countryNow = (state, { side, country }) => {
  const names = countriesFor(state, side);
  return names.includes(country) ? country : names[0] ?? null;
};

let made = { key: null }, last = { parts: [] };

/** The ensemble that the tool has in hand, or null. What it is made of changes with the year, the level and the side. */
export function ensembleInHand(app) {
  const { template: id, side, level } = optionsOf(app), { state } = app.store, year = Number(clock(state).date.slice(0, 4));
  const country = countryNow(state, optionsOf(app)), key = [id, side, level, year, country, language()].join(' ');
  if (made.key === key) return made.ensemble;
  const template = id && templateById(id);
  made = { key, template, ensemble: isEnsembleTemplate(template) ? ensembleFrom(template, { year, side, level, country }) : null };
  return made.ensemble;
}
/** What was read of it is old: it has another name, or another one has its place. */
export const forgetInHand = () => { made = { key: null }; };

/**
 * Where all of it would stand now, or null when no place was shown.
 * @returns {{ ensemble: Object, spot: import('../../../engine/ensembles.js').At, laid: import('../../../engine/ensembles.js').Laid,
 *   side: string, country: string, texts: string[] } | null}
 */
export function laidInHand(app) {
  if (app.session?.tool.get().name !== 'template') return null;
  const { spot, side } = optionsOf(app), { state, terrain } = app.store, ensemble = spot && ensembleInHand(app);
  if (!ensemble) return null;
  const country = countryNow(state, optionsOf(app)), parts = [state, terrain, ensemble, spot, side, country];
  if (!parts.every((part, i) => part === last.parts[i])) {
    const laid = laidAt(app.store, ensemble, spot, { side, country });
    // what DCS takes nowhere, a vehicle in the water or a ship on the land: no button puts it there, and one of them is named
    const barred = laid.units.find(({ why }) => why === 'water' || why === 'land');
    const texts = [...laidTexts(app.store, laid, { country }), ...(barred ? [groundText(barred)] : [])];
    last = { parts, shown: { ensemble, spot, laid, side, country, texts, isBarred: Boolean(barred) } };
  }
  return last.shown;
}

const showAt = (app, spot) => setOption(app, 'spot', spot && Object.freeze({ x: Math.round(spot.x), y: Math.round(spot.y),
  headingDeg: normalDeg(Math.round(spot.headingDeg)) }));

/** Shows it there. One that was turned by hand stays so; else ours look at the enemy, or along the road, and the others as they were. */
export function showEnsemble(app, pos) {
  const { spot, side, isTurned } = optionsOf(app), { state, terrain } = app.store, { template } = made;
  const ahead = template.ensemble ? 0 : facing(state, side, pos);
  const road = template.faces === 'road' && onRoad(terrain, pos, spot?.headingDeg ?? ahead, ROAD_WITHIN_M);
  showAt(app, road || { ...pos, headingDeg: spot && isTurned ? spot.headingDeg : ahead });
  // the bar has grown: what it hides is brought back in sight
  requestAnimationFrame(() => {
    const units = laidInHand(app)?.laid.units;
    if (units?.length && !app.view3d && !isInSight(units)) showOnMap(units, map().getZoom());
  });
}

const turnTo = (app, headingDeg) => {
  app.session.tool.set('template', { isTurned: true });
  showAt(app, { ...optionsOf(app).spot, headingDeg });
};

/** Puts it where it shows, in one step of undo; all of its groups are then in hand. */
function placeIt(app) {
  const { session, store } = app, { laid, ensemble } = laidInHand(app);
  const result = store.run('place_ensemble', laid.input, 'op.placeEnsemble');
  if (!result.ok) return void message(refusalText(result.error), { kind: 'error' });
  const { inARow } = session.tool.get().options;
  session.tool.set('template', { spot: null, isTurned: false });
  if (!inARow) {
    session.tool.set('choose');
    session.many.set(result.groupIds);
  }
  return void message(t('ensemble.placed', { name: localName(ensemble.name) }), { kind: 'done' });
}

/** « Ailleurs »: the closest place where nothing is wrong, shown in its turn. */
function goElsewhere(app) {
  const { ensemble, spot, side, country } = laidInHand(app), { state, lookedAt: terrain } = app.store;
  const room = closestRoom(ensemble, spot, givenFor(state, { side, country }), { state, terrain, tables: loadTables() });
  if (!room) return void message(t('ensemble.noRoom'), { kind: 'error' });
  showAt(app, room.at);
  if (!isInSight([room.at])) showOnMap([spot, room.at]);
  return void message(t('ensemble.elsewhere.shown', { way: wayText(spot, room.at) }));
}

/** What changes the words of the bar, for it to be written again. */
export const ensembleWording = app => {
  const shown = laidInHand(app), options = optionsOf(app), whose = [options.side, countryNow(app.store.state, options)];
  return [...whose, ...(shown ? [shown.spot.headingDeg, ...shown.texts] : ['none'])].join(' ');
};

export function ensembleOptions(app, chooseAnother) {
  const { side } = optionsOf(app), { state } = app.store, ensemble = ensembleInHand(app), shown = laidInHand(app);
  const names = countriesFor(state, side);
  const first = [
    sideField(app, side),
    names.length > 1 && select({ label: t('group.country'), value: countryNow(state, optionsOf(app)), name: 'ensemble.country',
      search: true, options: names.map(name => ({ value: name, label: name })), onChange: country => setOption(app, 'country', country) }),
    button({ label: t('tool.template.change', { name: localName(ensemble.name) }), name: 'tool-template', onClick: chooseAnother }),
  ];
  if (!shown) return [...first, inARowButton(app), tapText(t(ensemble.groups.every(({ category }) => category === 'ship')
    ? 'ensemble.tapTheSea' : 'ensemble.tap'))];
  const { laid, spot, texts } = shown, isWrong = laid.bad.size > 0, isGood = !isWrong && !laid.isOff;
  const said = el('span', { class: isGood ? 'mg-ensemble-said' : 'mg-ensemble-said mg-wrong', role: 'status' },
    texts.join(' ') || t('ensemble.fits', { n: laid.units.length }));
  const put = button({ label: t(isWrong ? 'ensemble.placeAsIs' : 'ensemble.place'), primary: !isWrong, name: 'ensemble.place',
    disabled: laid.isOff || shown.isBarred, onClick: () => placeIt(app) });
  put.classList.add('mg-stays');
  return [...first.slice(0, 2),
    numberField({ label: t('ensemble.heading'), name: 'ensemble.heading', value: spot.headingDeg, min: 0, max: 359, step: STEP_DEG,
      unit: '°', onChange: deg => turnTo(app, deg) }),
    said,
    (isWrong || laid.isOff) && button({ label: t('ensemble.elsewhere.do'), primary: true, name: 'ensemble.elsewhere',
      onClick: () => goElsewhere(app) }),
    put,
    button({ label: t('ensemble.cancel'), icon: 'close', quiet: true, iconOnly: true, name: 'ensemble.cancel',
      onClick: () => showAt(app, null) })];
}

// ---- the hands on it

/** What moving or turning it by hand does: see hands.js. @param {'ghost'|'ghost-turn'} grip */
export function holdEnsemble(app, grip, from, hint) {
  const { spot } = optionsOf(app);
  const turned = point => Math.round(headingTo(spot, point) / STEP_DEG) * STEP_DEG;
  return {
    move(point, at) {
      if (grip === 'ghost-turn') return turnTo(app, turned(point));
      hint(at, wayText(from, point));
      return showAt(app, { ...spot, x: spot.x + point.x - from.x, y: spot.y + point.y - from.y });
    },
    end: () => hint(null),
    cancel() {
      hint(null);
      showAt(app, spot);
    },
  };
}

/** The same with the arrows of the keyboard. */
export function nudgeEnsemble(app, grip, movedBy) {
  const { spot } = optionsOf(app);
  return { shift: ({ right, down }) => (grip === 'ghost-turn' ? turnTo(app, spot.headingDeg + (right - down) / 10 * STEP_DEG)
    : showAt(app, { ...spot, ...movedBy(spot, right, down) })), end: () => {} };
}
