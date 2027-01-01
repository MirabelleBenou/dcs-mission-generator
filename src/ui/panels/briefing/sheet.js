/**
 * The notes of whoever runs the mission: what it does by itself, its radio commands, what is not certain. They tell the secrets that the
 * briefing keeps, so they go in no file: they are only copied from here.
 */
import { loadTables } from '../../../core/tables.js';
import { surprisesOf } from '../../../core/triggers/surprises.js';
import { flagOf } from '../../../core/triggers/sentences.js';
import { carriages } from '../../../core/carriage.js';
import { clock, groupById, groups, tasksAt } from '../../../core/views.js';
import { transportsOf } from '../../../export/carried.js';
import { f10Drawings } from '../../../export/f10.js';
import { wantsMaps } from '../../../export/in_dcs.js';
import { storyOf } from '../../../export/story.js';
import { el } from '../../dom.js';
import { language, t } from '../../i18n.js';
import { button, message, note, section } from '../../kit.js';
import { groupTitle, titleOf } from '../../titles.js';
import { toldWith } from '../../told.js';
import { drawnText, isPast } from '../../why.js';
import { firstText, hourText, number, sideName } from '../../words.js';
import { checksOf, wrongText } from '../checks.js';
import { isSeen, sentenceOf } from '../equipment/words.js';
import { recipeOf, textOf, titleOfRecipe } from '../triggers/words.js';

const COMMANDS = ['radioCommand', 'threatSwitchedOff'];
const RE_MENU = /^a_add_radio_item/;

/**
 * @param {import('../../app.js').App} app
 * @returns {{ title: string, lines: string[] }[]}
 */
export function sheetOf(app) {
  const { state } = app.store, { sentences, fromFile, scripts } = app.store.run('list_triggers', {});
  const isCommand = ({ recipe }) => COMMANDS.includes(recipe);
  const alone = [
    ...sentences.filter(sentence => !isCommand(sentence)).map(sentence => textOf(state, sentence)),
    ...scripts.map(({ name, loadAt }) => t(`sheet.script.${loadAt}`, { name })),
    fromFile.length > 0 && t('sheet.file', { n: fromFile.length }),
  ];
  const menus = fromFile.flatMap(({ actions }) => actions).filter(({ code }) => RE_MENU.test(code))
    .map(({ values }) => values.radiotext?.value);
  const commands = [
    ...sentences.filter(isCommand).map(sentence => t('sheet.command', { text: bare(textOf(state, sentence)),
      side: sideName(sentence.values.side).toLowerCase() })),
    ...menus.filter(Boolean).map(text => t('sheet.commandOfFile', { text })),
  ];
  const men = [...sentences.filter(({ recipe }) => recipe === 'troopsCarried').map(sentence => menText(state, sentence)),
    ...sentences.filter(({ recipe }) => recipe === 'troopsArrived').map(sentence => menOfAiText(state, sentence))].filter(Boolean);
  const parts = [['alone', alone], ...(men.length ? [['men', men]] : []), ['commands', commands], ['unsure', unsureOf(app, sentences)]];
  return parts.map(([name, lines]) => ({
    title: t(`sheet.${name}`), lines: lines.filter(Boolean).length ? [...new Set(lines.filter(Boolean))] : [t('sheet.nothing')] }));
}

/** Who is taken, in how many trips, by when, and the flags of DCS that count them: to follow it, or to add triggers of one's own. */
function menText(state, { id, values: { flightId, troops, manKg } }) {
  const flight = groupById(state, flightId), squads = troops.map(one => groupById(state, one)).filter(Boolean);
  if (!flight || !squads.length) return null;
  const each = Math.max(...squads.map(({ units }) => units.length)), flag = flagOf(id), kg = number(each * manKg);
  const told = transportsOf({ state, tables: loadTables() }, flight.side, () => null).find(({ key }) => key === String(id));
  return [t('sheet.men.who', { flight: groupTitle(flight), groups: t('count.groups', { n: squads.length }), each, kg }),
    t('sheet.men.trips', { n: told?.trips ?? Math.ceil(squads.length / flight.units.length) }),
    hourSaid(state, told?.byS), t('sheet.men.flags', { flag })].filter(Boolean).join(' ');
}

const hourSaid = (state, byS) => byS && t('sheet.men.hour', { hour: hourText(clock(state).startS + byS) });

/** The same for those whom the AI takes: its orders do it, and the sentence only counts them. */
function menOfAiText(state, { id, values: { troops, beforeS } }) {
  const lift = carriages(state, loadTables()).find(({ how, troops: its }) => how === 'ai' && its.some(one => troops.includes(one)));
  const squads = troops.map(one => groupById(state, one)).filter(Boolean), flight = lift && groupById(state, lift.flightId);
  if (!flight || !squads.length) return null;
  const each = Math.max(...squads.map(({ units }) => units.length)), kg = number(each * loadTables().transports.manKg);
  return [t('sheet.men.who', { flight: groupTitle(flight), groups: t('count.groups', { n: squads.length }), each, kg }),
    hourSaid(state, beforeS), t('sheet.men.flag.ai', { flag: flagOf(id) })].filter(Boolean).join(' ');
}

const bare = text => text.replace(/\.$/, '');

function unsureOf(app, sentences) {
  const { state } = app.store, all = groups(state), called = surprisesOf(state), told = toldWith(app);
  const { traps } = loadTables().triggerRecipes;
  const story = storyOf(state, all, state.meta.generator?.order?.side ?? told.side);
  const wrong = checksOf(app).filter(({ state: result }) => result === 'toSee');
  const ours = all.filter(({ meta }) => meta?.source || meta?.touched);
  return [
    ...sentences.filter(({ recipe }) => recipeOf(recipe).unseen).map(({ recipe }) =>
      t(recipeOf(recipe).unseen === 'players' ? 'sheet.unseen.players' : 'sheet.unseen', { title: titleOfRecipe(recipe) })),
    ...sentences.flatMap(({ recipe, traps: known }) => known.map(trap =>
      t('sheet.check', { title: titleOfRecipe(recipe), text: traps[trap][language()] }))),
    ...ours.flatMap(group => unseenTasks(state, group)),
    ...all.filter(({ id, lateActivation }) => lateActivation && !called.has(id))
      .map(group => t('sheet.neverCalled', { name: groupTitle(group) })),
    story?.isUrgent && t('sheet.holds'),
    story?.atOnce && t('sheet.atOnce'),
    ...(story?.genre === 'support' ? state.meta.generator.refused ?? [] : [])
      .filter(one => one.code === 'FORCE_CRUSHED' && !isPast(state, one))
      .map(one => drawnText(one)),
    f10Drawings(state).drawings.length > 0 && t('sheet.f10'),
    wantsMaps(state) && t('sheet.map'),
    ...wrong.map(({ code, params }) => t('sheet.check', { title: firstText([`check.${code}`, 'check.other'], { code }),
      text: wrongText({ code, params }) })),
  ];
}

const unseenTasks = (state, group) => group.route.flatMap(({ tasks }, index) => (tasks ? tasksAt(state, group.id, index) : []))
  .filter(({ task, enabled }) => task && enabled && !isSeen(task))
  .map(entry => t('sheet.unseenTask', { name: groupTitle(group), task: sentenceOf(state, group, entry) }));

/** The notes as a text that can be pasted anywhere. */
export const sheetText = app => [t('sheet.name', { name: titleOf(app) || t('mission.unnamed') }),
  ...sheetOf(app).map(({ title, lines }) => [title, ...lines.map(line => `- ${line}`)].join('\n'))].join('\n\n');

/** @param {import('../../app.js').App} app */
export const sheetSection = app => section({ id: 'briefing.sheet', title: t('sheet.title'), summary: t('sheet.summary'), open: false,
  body: () => bodyOf(app) });

function bodyOf(app) {
  const text = sheetText(app), field = el('textarea', { class: 'mg-sheet', readonly: true, rows: Math.min(18, text.split('\n').length + 2),
    'aria-label': t('sheet.title') });
  field.value = text;
  const give = button({ label: t('sheet.copy'), icon: 'copy', primary: true, name: 'sheet.copy', onClick: () => copy(field) });
  return [note(t('sheet.text')), el('div', { class: 'mg-field' }, field), el('div', { class: 'mg-row' }, give)];
}

/** Some browsers refuse: the text is then selected, one gesture away. */
async function copy(field) {
  field.select();
  try {
    await navigator.clipboard.writeText(field.value);
    message(t('sheet.copied'), { kind: 'done' });
  } catch {
    message(t('sheet.notCopied'));
  }
}
