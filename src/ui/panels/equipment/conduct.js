/** How the AI behaves, whatever it is doing: the options of DCS, from the start or from a point of the route on. */
import { optionsFor } from '../../../core/options.js';
import { tasksAt } from '../../../core/views.js';
import { isAircraft } from '../../../core/kinds.js';
import { t } from '../../i18n.js';
import { note, section, select, textField } from '../../kit.js';
import { tryTo } from '../run.js';
import { optionText, optionValueText } from './words.js';

/** What most users look for, by category; the rest is one touch away. */
const FIRST = ['roe', 'reactionToThreat', 'radar', 'flares', 'flightFormation', 'rtbOnBingo', 'interceptRangePct', 'targets', 'columnGapM'];
/** Those that « Attributs » sets already for a group on the ground. */
const ELSEWHERE = ['roe', 'alarm', 'dispersalS'];
const NONE = '';

/** The point that the options are for, as the user last chose it. */
const picked = { group: null, index: 0 };

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group */
export function conductSection(app, group) {
  if (picked.group !== group.id || picked.index >= group.route.length) Object.assign(picked, { group: group.id, index: 0 });
  const { index } = picked, flies = isAircraft(group.category);
  const said = i => Object.fromEntries(tasksAt(app.store.state, group.id, i).filter(({ option, enabled }) => option && enabled)
    .map(({ option, value }) => [option, value]));
  const isHere = name => flies || index > 0 || !ELSEWHERE.includes(name);
  const all = optionsFor(group.category).filter(({ option }) => isHere(option)), now = said(index);
  const everywhere = group.route.flatMap((_, i) => Object.entries(said(i)).filter(([name]) => flies || i > 0 || !ELSEWHERE.includes(name)));
  const [first, others] = [true, false].map(wanted => all.filter(({ option }) => (FIRST.includes(option) || option in now) === wanted));
  const field = one => optionField(app, group, index, one, now[one.option]);
  return section({ id: 'group.conduct', title: t('conduct.title'), open: false, summary: summaryOf(everywhere), body: () => [
    group.route.length > 1 && select({ label: t('conduct.from'), name: 'conduct.from', value: String(index),
      options: group.route.map(({ name }, i) =>
        ({ value: String(i), label: name || (i ? t('route.point', { index: i }) : t('route.start')) })),
      onChange: value => {
        picked.index = Number(value);
        app.show(app.panel);
      } }),
    ...first.map(field),
    others.length > 0 && section({ id: 'group.conduct.others', title: t('conduct.others'), open: false, summary: String(others.length),
      body: () => others.map(field) }),
    note(t('conduct.text'))] });
}

function summaryOf(options) {
  if (!options.length) return t('orders.usual');
  const [[option, value]] = options;
  if (options.length > 1) return t('conduct.count', { n: options.length });
  return t('conduct.one', { option: optionText(option), value: optionValueText(option, value) });
}

/** « Par défaut » takes the option away: DCS then does as it does by itself. */
function optionField(app, group, index, { option, values, range }, now) {
  const set = value => tryTo(app, 'set_ai_option', { groupId: group.id, option, value, index }, 'op.conduct');
  const label = optionText(option), name = `conduct.${option}`;
  if (range) {
    const [low, high] = range, check = typed => {
      const value = Number(typed.trim().replace(',', '.'));
      if (!typed.trim()) return now === undefined ? '' : set(null);
      return value >= low && value <= high ? set(value) : t('kit.between', { min: low, max: high });
    };
    return textField({ label, name, value: now === undefined ? '' : String(now), placeholder: t('orders.usual'), check,
      onChange: () => {} });
  }
  const known = values ?? [true, false], shown = now === undefined ? NONE : String(now);
  const strange = shown !== NONE && !known.map(String).includes(shown)
    ? [{ value: shown, label: t('conduct.kept', { value: shown }) }] : [];
  return select({ label, name, value: shown, options: [{ value: NONE, label: t('conduct.usual') }, ...strange,
    ...known.map(value => ({ value: String(value), label: optionValueText(option, value) }))],
  onChange: value => set(value === NONE ? null : values ? value : value === 'true') });
}
