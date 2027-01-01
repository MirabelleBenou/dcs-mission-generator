/** What is around the groups: the mission itself, its day, its briefing. */
import { append, assign, fromJS, get, isTable, list, relist, setIn } from '../lua.js';
import { blankMission } from '../blank.js';
import { addEntry, setText } from '../dictionary.js';
import { followText } from '../languages.js';
import { mission, sideOfCountry } from '../edit.js';
import { isLife, makesWay } from '../life.js';
import { briefing, clock, groups } from '../views.js';
import { countryInfo } from '../tables.js';
import { EVENT } from '../meta.js';
import { withMeta, withRoot } from '../state.js';
import { Refusal } from '../refusal.js';
import { LONG_TEXT, NAME, REFUSALS, SIDE, TEXT, TITLE, defineOp, fields, runChecked } from './define.js';
import { deleteObjects } from './remove.js';

const DATE = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const START = { type: 'integer', minimum: 0, maximum: 86399 };
const BAD_DATE = { code: 'BAD_VALUE', when: 'a day that is not in the calendar, or an hour that is not in the day' };

/** « 1985-06-01 » as DCS writes a date. */
function dateOf(text) {
  const [Year, Month, Day] = text.split('-').map(Number),
    day = new Date(Date.UTC(Year, Month - 1, Day));
  if (Year < 1900 || day.getUTCMonth() !== Month - 1 || day.getUTCDate() !== Day)
    throw new Refusal('BAD_VALUE', { field: 'date', value: text });
  return { Year, Month, Day };
}

export const newMission = defineOp({
  name: 'new_mission',
  kind: 'file',
  summary: 'Starts a mission with nothing on it.',
  input: fields({ theatre: NAME, 'date?': DATE, 'startS?': START, 'sides?': { enum: ['coldWar', 'modern'] } }),
  refuses: [{ code: 'UNKNOWN_THEATRE', when: 'a map that we do not know' }, BAD_DATE],
  run({ tables }, { date, ...wanted }) {
    return { state: blankMission(tables, { ...wanted, ...(date && { date: dateOf(date) }) }), changed: null };
  },
});

export const setDateTime = defineOp({
  name: 'set_date_time',
  summary: 'Sets the day and the hour at which the mission starts, in the time of the theatre.',
  input: fields({ 'date?': DATE, 'startS?': START }),
  refuses: [BAD_DATE],
  returns: { date: 'the day now', startS: 'the hour now, in seconds after midnight' },
  run({ state }, { date, startS }) {
    const { root } = state.docs.mission,
      old = get(root, 'date');
    const dated = date === undefined ? root : setIn(root, ['date'], isTable(old) ? assign(old, dateOf(date)) : dateOf(date));
    const next = withRoot(state, 'mission', startS === undefined ? dated : setIn(dated, ['start_time'], startS));
    return { state: next, changed: [{ kind: 'mission', id: 'clock' }], ...clock(next) };
  },
});

export const setCountrySide = defineOp({
  name: 'set_country_side',
  summary: 'Puts a country on a side, as long as it has nothing in the mission. What gave life to a base in its colours goes away.',
  input: fields({ country: NAME, side: SIDE }),
  refuses: [REFUSALS.unknownCountry, { code: 'COUNTRY_IN_USE', when: 'the country has groups in the mission: `count` says how many' }],
  run(ctx, { country, side }) {
    const { tables } = ctx,
      info = countryInfo(tables, country);
    if (!info) throw new Refusal('UNKNOWN_COUNTRY', { country });
    const now = sideOfCountry(ctx.state, info.id);
    if (now === side) return {};
    const his = groups(ctx.state).filter((group) => group.countryId === info.id),
      forTheEye = his.filter((group) => isLife(group) && makesWay(ctx.state, group.id)),
      count = his.length - forTheEye.length;
    if (count) throw new Refusal('COUNTRY_IN_USE', { country, count });
    const refs = forTheEye.map(({ id }) => ({ kind: 'group', id })),
      state = refs.length ? runChecked(deleteObjects, ctx, { refs, evenIfReferenced: true }).state : ctx.state;
    const { root } = state.docs.mission,
      members = (name) => get(root, 'coalitions', name);
    const without = now
      ? setIn(
          root,
          ['coalitions', now],
          relist(
            members(now),
            list(members(now)).filter((id) => id !== info.id),
          ),
        )
      : root;
    const joined = append(isTable(members(side)) ? members(side) : fromJS({}), info.id)[0];
    return {
      state: withRoot(state, 'mission', setIn(without, ['coalitions', side], joined)),
      changed: [...refs, { kind: 'mission', id: 'sides' }],
      warnings: refs.length ? [{ code: 'LIFE_CHANGED_SIDE', params: { n: refs.length }, refs: [] }] : [],
    };
  },
});

export const setEvent = defineOp({
  name: 'set_event',
  summary: 'Attaches the mission to an event of a Ready Room, or detaches it with null: nothing for DCS.',
  input: fields({ event: { ...EVENT, type: ['object', 'null'] } }),
  run({ state }, { event }) {
    return { state: withMeta(state, { event }), changed: [{ kind: 'mission', id: 'event' }] };
  },
});

export const setGenerator = defineOp({
  name: 'set_generator',
  summary: 'Notes the order that the generator was given and what it said, to draw again later: nothing for DCS.',
  input: fields({
    order: { type: 'object' },
    'tries?': { type: 'object' },
    'slots?': { type: 'object' },
    'refused?': { type: 'array', items: { type: 'object' } },
    'summary?': { type: ['object', 'null'] },
  }),
  run({ state }, { order, tries = {}, slots = {}, refused = [], summary = null }) {
    return {
      state: withMeta(state, { generator: { order, tries, slots, refused, summary } }),
      changed: [{ kind: 'mission', id: 'generator' }],
    };
  },
});

// ---------------------------------------------------------------- briefing

const TEXTS = {
  title: 'sortie',
  situation: 'descriptionText',
  blueTask: 'descriptionBlueTask',
  redTask: 'descriptionRedTask',
  neutralTask: 'descriptionNeutralsTask',
};

export const setBriefing = defineOp({
  name: 'set_briefing',
  summary:
    'Writes the briefing: the title, on one line, the situation and the task of each side, as long as they have to be; the rest stays.',
  input: fields(Object.fromEntries(Object.keys(TEXTS).map((name) => [`${name}?`, name === 'title' ? TITLE : LONG_TEXT]))),
  returns: { briefing: 'the briefing now, as in `briefing(state)`' },
  run({ state }, wanted) {
    const warnings = [];
    let next = state;
    for (const [name, text] of Object.entries(wanted)) {
      const { state: said, others } = writeText(next, TEXTS[name], text.replace(/\r\n?/g, '\n'));
      warnings.push(...others.map((language) => ({ code: 'OTHER_LANGUAGE', params: { language, field: name }, refs: [] })));
      next = said;
    }
    return { state: next, changed: [{ kind: 'mission', id: 'briefing' }], warnings, briefing: briefing(next) };
  },
});

export const setBriefingLine = defineOp({
  name: 'set_briefing_line',
  summary:
    'Corrects a line of the briefing that is written from the mission, or gives back ours: `text` null. `level`: what the players were ' +
    'told of the enemy when it was written.',
  input: fields({ key: NAME, text: { ...LONG_TEXT, type: ['string', 'null'] }, 'from?': TEXT, 'level?': NAME }),
  returns: { corrections: 'every correction, by the key of its line' },
  run({ state }, { key, text, from = '', level }) {
    const { briefing, briefingLevels = {} } = state.meta,
      { [key]: old, ...others } = briefing,
      { [key]: oldLevel, ...otherLevels } = briefingLevels;
    const corrections = text === null ? others : { ...others, [key]: { text, from } },
      kept = text ? level : undefined; // a line that was taken away tells nothing
    if (oldLevel === kept && (text === null ? !old : old?.text === text && old.from === from)) return { corrections: briefing };
    const levels = oldLevel === kept ? {} : { briefingLevels: kept === undefined ? otherLevels : { ...otherLevels, [key]: kept } };
    const changed = [{ kind: 'mission', id: 'briefing' }];
    return { state: withMeta(state, { briefing: corrections, ...levels }), changed, corrections };
  },
});

/** The state with a text of the briefing written, in `DEFAULT` and in the languages where nobody had translated it. */
function writeText(state, field, text) {
  const ready = withKey(state, field),
    key = get(mission(ready), field),
    before = get(ready.docs.dictionary?.root, key);
  if (before === text) return { state, others: [] };
  const written = setText(ready, [field], text);
  return before === undefined ? { state: written, others: [] } : followText(written, key, before, text);
}

/** A mission without a key of the dictionary for a text gets one. */
function withKey(state, field) {
  const { dictionary } = state.docs;
  if (!dictionary || get(dictionary.root, get(mission(state), field)) !== undefined) return state;
  const [added, key] = addEntry(state, 'dictionary', `DictKey_${field}`, '');
  return withRoot(added, 'mission', setIn(mission(added), [field], key));
}
