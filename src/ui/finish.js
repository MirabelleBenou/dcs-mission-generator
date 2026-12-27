/** "Finish…": what comes out of the page. */
import { el } from './dom.js';
import { t } from './i18n.js';
import { button, card, openWindow } from './kit.js';
import { notTried } from './home.js';

/**
 * @typedef {Object} Output
 * @property {string} id         names its texts: `output.<id>.title` and `output.<id>.text`
 * @property {string} icon
 * @property {(app: import('./app.js').App) => void} [run]  without it, the output is shown with the version that brings it
 * @property {string} [version]
 */

/**
 * @param {import('./app.js').App} app
 * @param {{ build: Object, outputs: Output[] }} page
 */
export function openFinish(app, { build, outputs }) {
  const cards = outputs.map(output => card({ icon: output.icon, version: output.version, title: t(`output.${output.id}.title`),
    text: t(`output.${output.id}.text`), onClick: output.run && (() => output.run(app)) }));
  const { close } = openWindow({
    title: t('finish.title'),
    wide: true,
    body: [notTried(build) || '', el('div', { class: 'mg-cards mg-cards-wide' }, ...cards)],
    actions: [button({ label: t('kit.close'), onClick: () => close() })],
  });
}
