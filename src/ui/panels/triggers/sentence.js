/** A sentence of ours in the list: it reads as a sentence, and each of its underlined words opens its choice just below. */
import { loadTables } from '../../../core/tables.js';
import { teamOf } from '../../../core/team.js';
import { groupOfUnit, groups, zones } from '../../../core/views.js';
import { el } from '../../dom.js';
import { language, t } from '../../i18n.js';
import { button, note } from '../../kit.js';
import { written } from '../../refusals.js';
import { groupTitle } from '../../titles.js';
import { act } from '../run.js';
import { distanceText } from '../../units.js';
import { firstText, sideName } from '../../words.js';
import { blankField, settingField, sideField } from './blank.js';
import { settingsOf } from './settings.js';
import { frameSentence, showSentence, showZone } from './on_map.js';
import { nameOf, partsOf, recipeOf, titleOfRecipe } from './words.js';
import { change, changeAll, holdAgain, listed, opened, removeSentence, setOpen, start, writeAgain } from './write.js';

const blankName = ({ id }, field) => `trigger.${id}.${field}`;

/** Opens a sentence, or one of its blanks, or folds it all when `id` is null. @param {import('../../app.js').App} app */
export function open(app, sentence, field = null) {
  const isOther = sentence?.id !== opened.id;
  setOpen(app, sentence?.id, field);
  if (isOther) showZone(app, sentence);
  if (sentence) frameSentence(app, sentence);
  app.show(app.panel);
}

/** Goes to a sentence from elsewhere. */
export function openById(app, id) {
  app.panel = 'triggers';
  open(app, listed(app).sentences.find(sentence => sentence.id === id));
}

/** @param {import('../../app.js').App} app @param {Object} sentence  as `list_triggers` gives it */
export function sentenceCard(app, sentence) {
  const { id, recipe } = sentence, isOpen = opened.id === id, title = titleOfRecipe(recipe);
  const head = el('button', { type: 'button', class: 'mg-said-head', name: `trigger.${id}`, 'aria-expanded': String(isOpen),
    onclick: () => open(app, isOpen ? null : sentence) }, title);
  return el('li', { class: 'mg-said', 'data-open': isOpen, 'data-recipe': recipe },
    el('div', { class: 'mg-said-line' }, head, button({ label: t('triggers.remove', { title }), icon: 'trash', iconOnly: true, quiet: true,
      name: `trigger.${id}.remove`, onClick: () => removeSentence(app, sentence) })),
    el('p', { class: 'mg-phrase' }, ...partsOf(app.store.state, sentence).map(part => (part.field ? blankButton(app, sentence, part)
      : part.text))),
    isOpen && opened.field && choice(app, sentence),
    problems(app, sentence),
    isOpen && el('div', { class: 'mg-said-body' }, ...details(app, sentence)));
}

function blankButton(app, sentence, { field, text, missing }) {
  const isOpen = opened.id === sentence.id && opened.field === field;
  return el('button', { type: 'button', class: missing ? 'mg-blank mg-gone' : 'mg-blank', name: blankName(sentence, field),
    style: `--letters: ${text.length}`,
    'aria-expanded': String(isOpen), title: t(`triggers.blank.${field}`), onpointerdown: aimed(sentence, field),
    onclick: () => open(app, sentence, isOpen ? null : field) }, missing ? `⚠ ${text}` : text);
}

/**
 * A text that is being typed is taken as the finger leaves it for another blank: the panel is written again, and the click finds nothing.
 * The blank that was aimed at is then the one that opens.
 */
const aimed = (sentence, field) => event => {
  const typing = document.activeElement;
  if (!typing?.matches('input, textarea') || !typing.closest('.mg-said')) return;
  const before = { ...opened };
  Object.assign(opened, { id: sentence.id, field });
  event.target.addEventListener('pointercancel', () => Object.assign(opened, before), { once: true });      // it was a scroll
};

function choice(app, sentence) {
  const { field } = opened, blank = recipeOf(sentence.recipe).fields[field];
  const done = () => {
    opened.field = null;
    app.show(app.panel);
    document.querySelector(`[name="${blankName(sentence, field)}"]`)?.focus({ preventScroll: true });
  };
  return blankField(app, { sentence, field, blank, done, set: value => change(app, sentence, field, value) });
}

/** What one must know of it: whose it is, what DCS does with it, whether somebody has seen it play. */
function details(app, sentence) {
  const { traps, recipe } = sentence, { fields, unseen } = recipeOf(recipe), all = loadTables().triggerRecipes.traps;
  return [
    fields.side && !sentence.values.flightId && sideField({ sentence, set: side => change(app, sentence, 'side', side) }),
    ...traps.map(trap => note(all[trap][language()])),
    (unseen || Object.keys(sentence.values).some(name => fields[name]?.unseen))
      && note(t(unseen === 'players' ? 'triggers.unseen.players' : 'triggers.unseen')),
    sentence.zoneId && note(aboutZone(app.store, sentence)),
    ...settingsOf(sentence, (field, blank) => settingField(app, { sentence, field, blank, done: () => {},
      set: value => change(app, sentence, field, value) })),
    el('div', { class: 'mg-row' }, button({ label: t('triggers.show'), icon: 'map', name: `trigger.${sentence.id}.show`,
      onClick: () => showSentence(app, sentence) })),
  ].filter(Boolean);
}

/** Its zone is the user's to move, unless it goes with a group: then it is said, and that nobody has seen it in DCS yet. */
function aboutZone({ state }, { recipe, zoneId, fromZoneId }) {
  if (fromZoneId && recipe === 'troopsCarried') return t('triggers.zonesMove');
  const { linkedTo } = zones(state).find(({ id }) => id === zoneId);
  return linkedTo === null ? t('triggers.zoneMoves') : t('triggers.zoneRolls', { name: groupTitle(groupOfUnit(state, linkedTo)) });
}

// ---- what no longer holds, with the gesture that puts it right

/** By code: the words on the button, and what it does; null when there is nothing to offer. */
const REPAIRS = {
  ZONE_APART: (app, sentence) => [t('triggers.fix.recentre'), () => writeAgain(app, sentence)],
  ZONE_STAYS_BEHIND: (app, sentence) => [t('triggers.fix.follow'), () => writeAgain(app, sentence)],
  FLIGHT_CHANGED: (app, sentence) => [t('triggers.fix.again'), () => writeAgain(app, sentence)],
  MEN_CHANGED: (app, sentence) => [t('triggers.fix.men'), () => writeAgain(app, sentence)],
  TOO_HEAVY_WITH_MEN(app, { values: { flightId } }, { params: { fuelPct, barePct } }) {
    const load = more => act(app, 'set_payload', { groupId: flightId, ...more }, 'op.load');
    if (fuelPct !== undefined) return [t('triggers.fix.fuel', { percent: fuelPct }), () => load({ fuelShare: fuelPct / 100 })];
    return barePct === undefined ? null
      : [t('triggers.fix.bare', { percent: barePct }), () => load({ pylons: {}, fuelShare: barePct / 100 })];
  },
  THERE_AT_ONCE: (app, sentence) => [t('triggers.fix.wait'), () => holdAgain(app, sentence)],
  FLIGHT_OF_OTHER_SIDE: (app, sentence, { params: { side } }) => otherSide(app, sentence, side),
  /** The hour of the team goes with the flight that is late, and that of the others in the sentence with it. */
  WAKES_WITHOUT(app, sentence, { params: { flight: name, flightId: id } }) {
    const { state } = app.store, late = teamOf(state, groups(state))?.members.find(({ group, isOld }) => group.id === id && !isOld);
    return late && Math.abs(late.gapS) >= 60
      ? [t('check.LATE_FOR_TEAM.fix', { name }), () => act(app, 'set_team_hour', { groupId: id }, 'op.teamHour')] : null;
  },
  OWN_SIDE: (app, sentence, { params: { side } }) => otherSide(app, sentence, side),
  NAME_TOLD(app, sentence, { params: { field } }) {
    const text = recipeOf(sentence.recipe).fields[field].start[language()];
    return [t('triggers.fix.text', { text }), () => change(app, sentence, field, text)];
  },
  ALREADY_THERE: (app, sentence, { params: { fitsM, distanceM } }) => (fitsM < distanceM
    ? [t('triggers.fix.nearer', { distance: distanceText(fitsM) }), () => change(app, sentence, 'distanceM', fitsM)] : null),
  /** One gesture for all that is gone: the core refuses a sentence that still names some of it. */
  REFERENCE_GONE(app, sentence, { params: { field } }) {
    const gone = sentence.problems.filter(({ code }) => code === 'REFERENCE_GONE').map(({ params }) => params.field);
    const { values = {} } = start(app, sentence.recipe), { fields } = recipeOf(sentence.recipe), { state } = app.store;
    if (field !== gone[0] || !gone.every(name => values[name] || fields[name].optional)) return null;
    const names = gone.filter(name => values[name])
      .map(name => nameOf(state, typeof values[name] === 'object' ? values[name] : { kind: 'group', id: values[name] }));
    const taken = Object.fromEntries(gone.map(name => [name, values[name] ?? null]));
    // in place of a flight that is gone, the sentence may watch a kind of aircraft
    if (taken.flightId === null && values.aircraft) taken.aircraft = values.aircraft;
    return names.length ? [t('triggers.fix.take', { name: names.join(', ') }), () => changeAll(app, sentence, taken)] : null;
  },
};

const otherSide = (app, sentence, side) => [t('triggers.fix.side', { side: sideName(side).toLowerCase() }),
  () => change(app, sentence, 'side', side)];

/** What is wrong with a sentence, each with the gesture that puts it right; null when nothing is. */
export function problems(app, sentence) {
  if (!sentence.problems.length) return null;
  return el('ul', { class: 'mg-warnings' }, ...sentence.problems.map(problem => {
    const { code, params } = problem, text = firstText([`check.TRIGGER_TO_SEE.${code}`, 'check.TRIGGER_TO_SEE.wrong'], written(params));
    return el('li', {}, text, tooMany(problem), ' ', repairButton(app, sentence, problem, `trigger.${sentence.id}.${code}`));
  }));
}

/** When neither the fuel nor the weapons are enough, how many men would do. */
const tooMany = ({ params: { most } }) => most !== undefined && ` ${t('triggers.most', { n: most })}`;

/** The gesture that puts a problem of a sentence right, or null. */
export function repairButton(app, sentence, problem, name) {
  const repair = REPAIRS[problem.code]?.(app, sentence, problem);
  return repair && el('button', { type: 'button', class: 'mg-link', name, onclick: repair[1] }, repair[0]);
}
