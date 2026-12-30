/** « First mission »: from the home page to DCS in five steps, each with a picture of what one touches. */
import { el } from './dom.js';
import { pictureOf } from './first_pictures.js';
import { t } from './i18n.js';
import { button, openWindow } from './kit.js';

const STEPS = ['start', 'ask', 'edit', 'read', 'save'];

export function openFirstMission() {
  const steps = STEPS.map(step => el('li', {}, pictureOf(step), el('div', {}, el('h3', {}, t(`first.${step}`)),
    el('p', {}, t(`first.${step}.text`)))));
  const { close } = openWindow({ title: t('first.title'), wide: true, body: [el('p', {}, t('first.text')),
    el('ol', { class: 'mg-first' }, ...steps)], actions: [button({ label: t('kit.close'), onClick: () => close() })] });
}
