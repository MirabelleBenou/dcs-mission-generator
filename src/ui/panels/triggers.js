/** The triggers of the file, in plain words. They are kept as they are; writing some comes later. */
import { triggers } from '../../core/views.js';
import { el } from '../dom.js';
import { hasText, t } from '../i18n.js';
import { note, planned } from '../kit.js';
import { noMission } from './empty.js';

const WRITING_FROM = 'MG-V0.3.0';

/** @type {import('../shell.js').Panel} */
export const triggersPanel = {
  id: 'triggers',
  icon: 'triggers',
  shows: app => app.work?.id ?? '',
  render: app => (app.store ? list(triggers(app.store.state)) : noMission('triggers')),
};

function list(all) {
  return el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, t('tab.triggers')),
      el('p', {}, all.length ? t('triggers.kept', { n: all.length }) : t('triggers.none')))),
    el('ol', { class: 'mg-triggers' }, ...all.map(line)),
    el('div', { class: 'mg-pad' }, note(t('triggers.planned')), planned(WRITING_FROM)));
}

function line({ index, name, rules, actions }) {
  return el('li', {}, el('b', {}, name || t('triggers.unnamed', { index })),
    el('p', {}, el('span', {}, t('triggers.when')), ` ${said('rule', rules) || t('triggers.always')}`),
    el('p', {}, el('span', {}, t('triggers.then')), ` ${said('action', actions) || t('triggers.nothing')}`));
}

/** Each thing once, with its number: « un son (3) ». What we have no word for goes by the name DCS gives it. */
function said(kind, predicates) {
  const count = new Map();
  for (const predicate of predicates.filter(name => name !== 'or')) {
    const key = `${kind}.${predicate.replace(/_[gcsu]$/, '')}`, words = hasText(key) ? t(key) : predicate;
    count.set(words, (count.get(words) ?? 0) + 1);
  }
  return [...count].map(([words, n]) => (n > 1 ? `${words} (${n})` : words)).join(', ');
}
