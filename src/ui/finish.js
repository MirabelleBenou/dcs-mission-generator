/** « Terminer… »: what the players are told, the checks, the files. */
import { saveMiz } from '../core/miz.js';
import { groups } from '../core/views.js';
import { exportLayers } from '../export/layers.js';
import { exportPackages } from '../export/packages.js';
import { hasProjection } from '../export/projection.js';
import { exportWork } from '../export/work.js';
import { el } from './dom.js';
import { fileName, giveFile } from './files.js';
import { notTried } from './home.js';
import { language, t } from './i18n.js';
import { button, card, message, openWindow } from './kit.js';
import { sideOfPlayers, titleOf } from './titles.js';
import { checksOf } from './panels/checks.js';
import { sayRefusal } from './refusals.js';
import { drawnLayers } from './rp.js';
import { toldChoice, warningsList } from './told.js';

/**
 * @typedef {Object} Output
 * @property {string} id         names its texts: `output.<id>.title` and `output.<id>.text`
 * @property {string} icon
 * @property {(app: import('./app.js').App) => string|void} [missing]  the key of the text that says why it cannot be given now
 * @property {(app: import('./app.js').App) => void|Promise<void>} [run]  without it, the output is shown with the version that brings it
 * @property {string} [version]
 */

/**
 * @param {import('./app.js').App} app
 * @param {{ build: Object, outputs: Output[] }} page
 */
export function openFinish(app, { build, outputs }) {
  const body = el('div', { class: 'mg-finish' });
  const draw = () => body.replaceChildren(...[
    el('p', {}, countsText(app.store.state)), checksLine(app), notTried(build),
    toldChoice(app, draw), warningsList(exportWorkOf(app)?.warnings ?? []),
    el('h3', {}, t('finish.files')), el('div', { class: 'mg-cards mg-cards-wide' }, ...outputs.map(output => outputCard(app, output)))]
      .filter(Boolean));
  draw();
  const { close } = openWindow({ title: t('finish.title'), wide: true, body: [body],
    actions: [button({ label: t('kit.close'), onClick: () => close() })] });
}

function countsText(state) {
  const all = groups(state), ground = all.filter(({ category }) => category === 'vehicle')
    .reduce((sum, { units }) => sum + units.length, 0);
  const seats = all.reduce((sum, { players }) => sum + players, 0);
  return [t('finish.ground', { n: ground }), t('finish.groups', { n: all.length }), t('finish.seats', { n: seats })].join(', ') + '.';
}

function checksLine(app) {
  const wrong = checksOf(app).filter(({ ok }) => !ok);
  if (!wrong.length) return el('p', { class: 'mg-good' }, `✓ ${t('finish.checksGood')}`);
  const names = wrong.map(({ code }) => t(`check.${code}`)).join(', ');
  return el('p', {}, `⚠ ${t('finish.checksWrong', { names })}`, wrong.some(({ severity }) => severity === 'blocking')
    && ` ${t('finish.blocking')}`);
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

const nameOf = app => fileName(titleOf(app), 'mission');
const options = app => ({ lang: language(), intel: app.work.intel, side: sideOfPlayers(app),
  terrain: app.terrain, seed: app.work.id, drawings: drawnLayers(),
  createdAt: new Date().toISOString() });
const withoutProjection = app => (hasProjection(app.store.state.theatre) ? undefined : 'output.noProjection');
const exportWorkOf = app => (withoutProjection(app) ? null : exportWork(app.store.state, options(app)));
const giveJson = (name, file) => giveFile(name, `${JSON.stringify(file, null, 1)}\n`, 'application/json');
const done = name => message(t('finish.given', { name }), { kind: 'done' });

/** The mission is read again and compared before it is given: a file that differs never leaves the page. @type {Output} */
export const mizOutput = {
  id: 'miz',
  icon: 'file',
  async run(app) {
    const name = `${nameOf(app)}.miz`;
    try {
      giveFile(name, await saveMiz(app.store.state));
      done(name);
    } catch (error) {
      if (typeof error.code !== 'string') throw error;
      sayRefusal(error);
    }
  },
};

/** @type {Output} */
export const missionPlanOutput = {
  id: 'missionPlan',
  icon: 'briefing',
  missing: withoutProjection,
  run(app) {
    const name = `${nameOf(app)} - Mission Plan.json`;
    giveJson(name, exportWorkOf(app).file);
    done(name);
  },
};

/** One file for each flight of players. @type {Output} */
export const packagesOutput = {
  id: 'packages',
  icon: 'package',
  missing: app => withoutProjection(app) ?? (groups(app.store.state).some(({ players }) => players) ? undefined : 'output.packages.none'),
  run(app) {
    const { files } = exportPackages(app.store.state, options(app));
    for (const { flight, file } of files) giveJson(`${nameOf(app)} - ${fileName(flight, 'vol')}.json`, file);
    message(t('finish.packages', { n: files.length }), { kind: 'done' });
  },
};

/** @type {Output} */
export const layersOutput = {
  id: 'layers',
  icon: 'layers',
  missing: withoutProjection,
  run(app) {
    const name = `${nameOf(app)} - calques.json`;
    giveJson(name, exportLayers(app.store.state, options(app)).file);
    done(name);
  },
};
