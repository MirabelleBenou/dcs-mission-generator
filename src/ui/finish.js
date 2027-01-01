/** « Save… »: what the players are told, the checks, the files. */
import { isLife } from '../core/life.js';
import { saveMiz } from '../core/miz.js';
import { loadTables } from '../core/tables.js';
import { standsFor } from '../core/triggers/arrivals.js';
import { groups } from '../core/views.js';
import { writeBriefing } from '../export/briefing.js';
import { f10Drawings, f10Warnings, withF10 } from '../export/f10.js';
import { exportLayers } from '../export/layers.js';
import { exportPackage, exportPackages } from '../export/packages.js';
import { dcsMaps, drawOf, withDcsTexts, withLevel, withMaps } from '../export/in_dcs.js';
import { SIZE_PX, mapOf, theatreMap } from '../export/map_picture.js';
import { hasProjection } from '../export/projection.js';
import { exportWork } from '../export/work.js';
import { el } from './dom.js';
import { datedName, fileName, giveFile, joined } from './files.js';
import { triedInDcs } from './home.js';
import { t } from './i18n.js';
import { button, card, message, note, openWindow, section, tick } from './kit.js';
import { pngOf } from './png.js';
import { titleOf } from './titles.js';
import { openDrawings, whoSees } from './panels/briefing/drawings.js';
import { checksOf } from './panels/checks.js';
import { sayRefusal } from './refusals.js';
import { toldChoice, toldWith, warningsList } from './told.js';

/**
 * @typedef {Object} Output
 * @property {string} id         names its texts: `output.<id>.title` and `output.<id>.text`
 * @property {string} icon
 * @property {(app: import('./app.js').App) => string|void} [missing]  the key of the text that says why it cannot be given now
 * @property {(app: import('./app.js').App) => unknown} [run]  without it, the output is shown with the version that brings it
 * @property {string} [version]
 * @property {'mission'|'training'|'more'} [place]  the mission itself has the full button; a training, its own title; what few want is
 *   under « Other files »; without a place, it is one of the files for Mission Plan and Mission Map
 */

/**
 * @param {import('./app.js').App} app
 * @param {{ build: Object, outputs: Output[], handIn?: (app: import('./app.js').App) => HTMLElement }} page
 */
export function openFinish(app, { build, outputs, handIn }) {
  const body = el('div', { class: 'mg-finish' });
  const at = place => outputs.filter(output => output.place === place), [mission] = at('mission');
  const cards = place => el('div', { class: 'mg-cards mg-cards-wide' }, ...at(place).map(output => outputCard(app, output)));
  // drawn once: what it has read and said stays when the rest of the window is drawn again
  const toMission = handIn?.(app);
  const draw = () => body.replaceChildren(...[
    app.draft && note(t('finish.withoutDraft')), el('p', {}, countsText(app.store.state)), checksLine(app), triedInDcs(build),
    toldChoice(app, draw), briefingChoice(app), warningsList(warningsOf(app)), drawingsLine(app, () => close()),
    note(t('output.miz.text')), toMission,
    el('h3', {}, t('finish.files')), cards(undefined),
    el('h3', {}, t('finish.training')), cards('training'),
    section({ id: 'finish.more', title: t('finish.more'), open: false, body: [cards('more')] })]
      .filter(Boolean));
  draw();
  const next = el('p', { class: 'mg-next', role: 'status' });
  const save = button({ label: t('output.miz.save'), icon: 'file', primary: true, name: 'finish.save', onClick: async () => {
    save.disabled = true;
    const name = await mission.run(app).finally(() => { save.disabled = false; });
    next.textContent = name ? `${t('finish.given', { name })} ${t('finish.next')}` : '';
  } });
  const { close } = openWindow({ title: t('finish.title'), wide: true, body: [body],
    actions: [next, button({ label: t('kit.close'), onClick: () => close() }), save] });
}

/** What the files say of the enemy that they should not, whatever the map. */
const warningsOf = app => (exportWorkOf(app) ?? writeBriefing(app.store.state, toldWith(app))).warnings;

/** What is drawn on the map leaves with the files: how much, for whom, and what stays here. */
function drawingsLine(app, close) {
  const { state } = app.store;
  if (!state.meta.drawings.some(({ items }) => items.length)) return null;
  return el('div', { class: 'mg-drawn' }, el('p', {}, t('finish.drawings', { who: whoSees(f10Drawings(state)) }), ' ',
    button({ label: t('finish.drawings.choose'), quiet: true, name: 'finish.drawings', onClick: () => {
      close();
      openDrawings(app);
    } })), warningsList(f10Warnings(state, toldWith(app))));
}

function countsText(state) {
  const all = groups(state).filter(group => !standsFor(group) && !isLife(group));
  const ground = all.filter(({ category }) => category === 'vehicle')
    .reduce((sum, { units }) => sum + units.length, 0);
  const seats = all.reduce((sum, { players }) => sum + players, 0);
  const ships = all.filter(({ category }) => category === 'ship').reduce((sum, { units }) => sum + units.length, 0);
  const parts = [t('finish.ground', { n: ground }), ships > 0 && t('finish.ships', { n: ships }), t('count.groups', { n: all.length }),
    t('finish.seats', { n: seats })];
  return parts.filter(Boolean).join(', ') + '.';
}

function checksLine(app) {
  const checks = checksOf(app), wrong = checks.filter(({ state }) => state === 'toSee');
  const unlooked = checks.filter(({ state }) => state === 'notLooked').length;
  if (!wrong.length) {
    if (unlooked === checks.length) return el('p', {}, t('finish.checksNone'));
    return el('p', { class: 'mg-good' }, `✓ ${unlooked ? t('finish.checksUnlooked', { n: unlooked }) : t('finish.checksGood')}`);
  }
  const names = wrong.map(({ code }) => t(`check.${code}`)).join(', ');
  return el('p', {}, `⚠ ${t('finish.checksWrong', { names })}`, wrong.some(({ severity }) => severity === 'blocking')
    && ` ${t('finish.blocking')}`);
}

/** Is there nothing in the file that somebody else wrote? Then the briefing goes in without a question. */
const isOurs = ({ fileName, file }) => !fileName || file.whose === 'ours';

/**
 * A mission of ours takes the briefing. The file of somebody else never gets one by itself, whatever was changed in it: only when the
 * generator has put a mission there since it was opened, and nobody has written its text. A draw that came in the file without a briefing
 * was given so on purpose.
 */
function takesBriefing({ store: { state }, work, work: { file } }) {
  const draw = drawOf(state);
  return isOurs(work) || (work.ownBriefing ?? (file.whose === 'none' && draw !== null && draw !== file.draw));
}

function briefingChoice(app) {
  const { whose, changed } = app.work.file;
  if (isOurs(app.work)) return note(t('finish.briefing.always'));
  const retouched = whose === 'theirs' && changed.length > 0
    && note(t('finish.briefing.changed', { what: changed.map(name => t(`finish.briefing.${name}`)).join(', ') }));
  return el('div', {}, tick({ label: t(whose === 'none' ? 'finish.briefing.write' : 'finish.briefing.replace'), name: 'ownBriefing',
    value: takesBriefing(app), onChange: on => app.setWork({ ownBriefing: on }) }), retouched);
}

/**
 * The mission as the .miz has it, with its briefing and what is drawn for the F10 map. A file of ours that nobody touched is the same, to
 * the letter.
 * @param {import('./app.js').App} app
 * @returns {{ ok: true, state: Object } | { ok: false, error: { code: string, params: Object } }}
 */
export function missionToGive(app) {
  const told = withBriefing(app), { state } = app.store;
  if (!told.ok) return told;
  if (told.state === state && !app.isTouched()) return { ok: true, state: app.stateToWrite() };
  return withF10(told.state, { tables: loadTables() });
}

/**
 * The same with the maps of its briefing, that only the browser can turn into pictures. A mission is given without them if it cannot, and
 * `lacksMaps` says so.
 */
export async function missionWithMaps(app) {
  const written = missionToGive(app);
  if (!written.ok || (written.state === app.stateToWrite() && !app.isTouched())) return written;
  const { blue, red } = dcsMaps(written.state, toldWith(app)), draw = async svg => svg && pngOf(svg, SIZE_PX);
  const tables = loadTables();
  try {
    return withMaps(written.state, { tables, maps: { blue: await draw(blue), red: await draw(red) } });
  } catch {
    return { ...withMaps(written.state, { tables, maps: { blue: null, red: null } }), lacksMaps: true };
  }
}

function withBriefing(app) {
  const { store: { state }, work, work: { file } } = app, tables = loadTables(), asIs = { ok: true, state };
  const isSameLevel = work.intel === (file.intel ?? 'known');
  if (!takesBriefing(app)) return isSameLevel ? asIs : withLevel(state, { tables, intel: work.intel });
  const isAsOpened = isSameLevel && work.lang === file.lang && work.side === file.side && !app.isTouched();
  if (file.whose === 'ours' && isAsOpened) return asIs;
  return withDcsTexts(state, { ...toldWith(app), tables, saidSide: work.side });
}

function outputCard(app, output) {
  const missing = output.run && output.missing?.(app);
  const give = async event => {
    const { currentTarget: used } = event;
    used.disabled = true;
    await output.run(app);
    used.disabled = false;
  };
  return card({ icon: output.icon, version: output.version, title: t(`output.${output.id}.title`),
    text: missing ? t(missing) : t(`output.${output.id}.text`), onClick: output.run && !missing && give });
}

// ---- the files

const nameOf = app => datedName({ title: titleOf(app), opened: app.work.fileName }, new Date());
export const flightPackages = app => exportPackages(app.store.state, options(app)).files;
const options = app => ({ ...toldWith(app), seed: app.work.id, createdAt: new Date().toISOString(),
  version: globalThis.MG_BUILD?.version });
export const withoutProjection = app => (hasProjection(app.store.state.theatre) ? undefined : 'output.noProjection');
const exportWorkOf = app => (withoutProjection(app) ? null : exportWork(app.store.state, options(app)));
/**
 * The work file for Mission Plan, with the two maps of its briefing: without them where the browser cannot draw one.
 * @param {import('./app.js').App} app
 */
export async function workOf(app) {
  const { state } = app.store, given = options(app);
  const pictureOf = async svg => svg && pngOf(svg, SIZE_PX).then(png => `data:image/png;base64,${png}`, () => null);
  const [cover, sitac] = [await pictureOf(theatreMap(state, given)), await pictureOf(mapOf(state, given)?.svg)];
  return exportWork(state, { ...given, maps: { cover, sitac } }).file;
}

/** @param {import('./app.js').App} app */
export async function saveWork(app) {
  const name = `${nameOf(app)}_Mission_Plan.json`;
  giveJson(name, await workOf(app));
  done(name);
}

const giveJson = (name, file) => giveFile(name, `${JSON.stringify(file, null, 1)}\n`, 'application/json');
const done = name => message(t('finish.given', { name }), { kind: 'done' });

/** The mission is read again and compared before it is given: a file that differs never leaves the page. `run` gives its name, or ''.
 * @type {Output} */
export const mizOutput = {
  id: 'miz',
  icon: 'file',
  place: 'mission',
  async run(app) {
    const name = `${nameOf(app)}.miz`, bytes = await mizOf(app);
    if (!bytes) return '';
    giveFile(name, bytes);
    return name;
  },
};

/** The .miz as it is given, or null once the reason why not is said. @param {import('./app.js').App} app */
export async function mizOf(app) {
  try {
    const written = await missionWithMaps(app);
    if (!written.ok) {
      sayRefusal(written.error);
      return null;
    }
    const bytes = await saveMiz(written.state);
    if (written.lacksMaps) message(t('briefingMap.failed'));
    return bytes;
  } catch (error) {
    if (typeof error.code !== 'string') throw error;
    sayRefusal(error);
    return null;
  }
}

/** @type {Output} */
export const missionPlanOutput = {
  id: 'missionPlan',
  icon: 'plan',
  missing: withoutProjection,
  run: saveWork,
};

export const withoutFlights = app => withoutProjection(app)
  ?? (groups(app.store.state).some(({ players }) => players) ? undefined : 'output.packages.none');

/** All the flights of players in one file. @type {Output} */
export const packageOutput = {
  id: 'package',
  icon: 'package',
  missing: withoutFlights,
  run(app) {
    const name = `${nameOf(app)}_${t('file.package')}.json`, { file } = exportPackage(app.store.state, options(app));
    if (!file) return message(t('output.packages.none'));
    giveJson(name, file);
    done(name);
  },
};

/** One file for each of them. @type {Output} */
export const packagesOutput = {
  id: 'packages',
  icon: 'package',
  place: 'more',
  missing: withoutFlights,
  run(app) {
    const { files } = exportPackages(app.store.state, options(app)), name = nameOf(app);
    for (const { flight, file } of files) giveJson(`${name}_${joined(fileName(flight, t('file.flight')))}.json`, file);
    message(t('finish.packages', { n: files.length }), { kind: 'done' });
  },
};

/** @type {Output} */
export const layersOutput = {
  id: 'layers',
  icon: 'layers',
  missing: withoutProjection,
  run(app) {
    const name = `${nameOf(app)}_${t('file.layers')}.json`;
    giveJson(name, exportLayers(app.store.state, options(app)).file);
    done(name);
  },
};
