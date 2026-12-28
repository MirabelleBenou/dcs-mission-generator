/** The map of the briefing screen of DCS: it is shown as the players will have it, and goes in the .miz when the user wants it. */
import { MAP_KEY, wantsMaps } from '../../../export/in_dcs.js';
import { firstNames } from '../../../export/f10.js';
import { mapOf } from '../../../export/map_picture.js';
import { groups } from '../../../core/views.js';
import { el } from '../../dom.js';
import { t } from '../../i18n.js';
import { note, section, tick } from '../../kit.js';
import { addressOf } from '../../png.js';
import { toldWith } from '../../told.js';
import { act } from '../run.js';

/** @param {import('../../app.js').App} app */
export function mapSection(app) {
  const isWanted = wantsMaps(app.store.state), summary = t(isWanted ? 'briefingMap.summary.in' : 'briefingMap.summary.out');
  return section({ id: 'briefing.map', title: t('briefingMap.title'), summary, open: false, body: () => bodyOf(app, isWanted) });
}

function bodyOf(app, isWanted) {
  const { state } = app.store, told = toldWith(app), { svg, outside = [] } = mapOf(state, told) ?? {};
  if (!svg && !isWanted) return [note(t('briefingMap.none'))];
  const isPlayedByBoth = groups(state).some(({ side, players }) => players && side !== told.side);
  return [
    note(t('briefingMap.text')),
    tick({ label: t('briefingMap.add'), name: 'briefing.map', value: isWanted,
      onChange: on => act(app, 'set_briefing_line', { key: MAP_KEY, text: on ? 'yes' : null }, 'op.setBriefingMap') }),
    svg ? el('img', { class: 'mg-map-picture', src: addressOf(svg), alt: t('briefingMap.alt') }) : note(t('briefingMap.none')),
    outside.length > 0 && note(t('briefingMap.outside', { n: outside.length, names: firstNames(outside).join(', ') })),
    isPlayedByBoth && note(t('briefingMap.other')),
    note(t('briefingMap.unseen')),
  ];
}
