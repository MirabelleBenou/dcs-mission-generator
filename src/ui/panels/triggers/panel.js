/** The tab « Déclencheurs »: our sentences, what the generator offers, then the triggers of the file, which are kept as they are. */
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { button, section } from '../../kit.js';
import { noMission } from '../empty.js';
import { fileTriggers } from './file.js';
import { openNew } from './new.js';
import { offeredSection } from './offered.js';
import { sentenceCard } from './sentence.js';
import { listed, opened, setOpen } from './write.js';

/** Past this many, those of the file are folded at first. */
const FEW = 12;

/** @type {import('../../shell.js').Panel} */
export const triggersPanel = {
  id: 'triggers',
  icon: 'triggers',
  shows: app => app.work?.id ?? '',
  render: app => (app.store ? page(app) : noMission('triggers')),
};

function page(app) {
  if (opened.work !== app.work.id) setOpen(app);
  const { sentences, fromFile } = listed(app);
  return el('div', {},
    el('header', { class: 'mg-heading' }, el('div', {}, el('h2', { tabindex: -1 }, t('tab.triggers')),
      el('p', {}, t(sentences.length ? 'triggers.help' : fromFile.length ? 'triggers.noneOfOurs' : 'triggers.none')))),
    sentences.length > 0 && el('ol', { class: 'mg-saids' }, ...sentences.map(sentence => sentenceCard(app, sentence))),
    el('div', { class: 'mg-pad' }, button({ label: t('triggers.add'), icon: 'plus', name: 'triggers.add',
      onClick: () => openNew(app) })),
    offeredSection(app),
    fromFile.length > 0 && section({ id: 'triggers.file', title: t('triggers.file'), open: fromFile.length <= FEW,
      summary: String(fromFile.length), body: () => [fileTriggers(app, fromFile)] }));
}
