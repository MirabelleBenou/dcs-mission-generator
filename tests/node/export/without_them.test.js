/** Helicopters that leave later than the planes they fly with, and a transport whose time limit somebody took away or put back. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { limitOf } from '../../../src/core/lift-hour.js';
import { clock, groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { writeBriefing } from '../../../src/export/briefing.js';
import { storyOf } from '../../../src/export/story.js';
import { useLanguage } from '../../../src/ui/i18n.js';
import { reasonsNow, whyText } from '../../../src/ui/why.js';
import { hourText } from '../../../src/ui/words.js';
import { flatland } from '../engine/flatland.js';
import { apply, blank, inSlot, orderWith, play, tables } from '../engine/mission_kit.js';

const [HINDS, PHANTOMS, HIPS] = [['Mi-24P', 4], ['F-4E-45MC', 2], ['Mi-8MT', 2]].map(([type, count]) => ({ type, count }));
/** A close support as the engine draws it, which has its own judges. */
function supportOf(changes) {
  const order = orderWith({ genre: 'support', seed: 'G0', players: { flights: [HINDS, PHANTOMS] }, ...changes });
  return apply(blank(), draw(order, { terrain: flatland, state: blank(), tables }).operations, flatland);
}
const told = (state, { order: { side } } = state.meta.generator) => storyOf(state, groups(state), side);
const briefing = (state, lang) => writeBriefing(state, { lang, side: state.meta.generator.order.side, terrain: flatland, intel: 'known' })
  .sections.flatMap(({ lines }) => lines.map(({ text }) => text)).join('\n').replace(/[\u00a0\u202f]/g, ' ');
const run = (state, op, input) => apply(state, [{ op, input }], flatland);
const sentencesIn = (state) => runOperation({ state, terrain: null, tables }, 'list_triggers', {}).sentences;
const fightIn = (state) => sentencesIn(state).find(({ recipe }) => recipe === 'fightWaits');
const later = (state, startS) => run(state, 'set_start', { groupId: inSlot(state, 'flight1')[0].id, start: 'parkingCold', startS });
const OF_BOTH = [{ date: '1970-06-15' }, { objective: { kind: 'mechanised' } }];

/** An hour as the French briefing writes it, from seconds after midnight. */
function frenchHour(seconds) {
  const [hours, minutes] = hourText(seconds).split(':');
  return `${Number(hours)} h${minutes === '00' ? '' : ` ${minutes}`}`;
}

test('helicopters half an hour late: the hour that is told is that of the planes, and it is said whom the fight is without', () => {
  for (const kind of OF_BOTH) {
    const drawn = supportOf(kind), late = later(drawn, 1800), { opensS } = drawn.meta.generator.summary.contact.waits;
    const [helicopters] = inSlot(late, 'flight1'), { values, problems } = fightIn(late);
    assert.ok(Math.abs(told(late).atS - values.othersAfterS - opensS) < 2, `${told(late).atS}: the planes are there before H`);
    assert.ok(told(late).atS < helicopters.route.find(({ name }) => name === 'OBJ').etaS - 600);
    const without = problems.find(({ code }) => code === 'WAKES_WITHOUT');
    assert.deepEqual([without.params.flight, without.refs[0].id], [helicopters.name, helicopters.id]);
    assert.ok(without.params.minutes >= 20 && without.params.minutes <= 31, `${without.params.minutes} min`);
    assert.match(briefing(late, 'fr'), /un autre vol passe avant, et le combat commence sans attendre : FLT-02/);
    assert.match(briefing(late, 'en'), /another flight is there before it, and the fight begins without waiting: FLT-02/);
    // the gesture that is known already puts all of it right
    const reset = run(late, 'set_team_hour', { groupId: helicopters.id });
    assert.deepEqual(fightIn(reset).problems, []);
    assert.ok(Math.abs(told(reset).atS - told(drawn).atS - (fightIn(reset).values.othersAfterS - values.othersAfterS)) < 90);
  }
});

test('on time, or hardly late, nobody is missed; and the briefing says from when the planes are enough', () => {
  for (const kind of OF_BOTH) {
    const drawn = supportOf(kind), { values, problems } = fightIn(drawn), { startS } = clock(drawn);
    assert.deepEqual([problems, told(drawn).waits.later.isFirst], [[], false]);
    const fromThen = `À partir de ${frenchHour(startS + values.othersAfterS)}, le combat commence même sans lui`;
    assert.ok(briefing(drawn, 'fr').includes(`${fromThen} si un autre vol est passé : FLT-02`), fromThen);
    assert.match(briefing(drawn, 'en'), /the fight begins even without it if another flight has been there: FLT-02/);
  }
  assert.doesNotMatch(briefing(supportOf({ players: { flights: [HINDS] } }), 'fr'), /même sans lui/);
});

test('the briefing says whose the tanks are, and nothing of those of the enemy to who knows nothing of him', () => {
  const state = supportOf({ ...OF_BOTH[0], players: { flights: [HINDS] } });
  const said = (intel) => writeBriefing(state, { lang: 'fr', side: 'blue', terrain: flatland, intel }).sections
    .flatMap(({ lines }) => lines.map(({ text }) => text)).join('\n');
  assert.match(said('known'), /Des chars (des deux camps|de notre camp|adverses) y prennent part/);
  assert.doesNotMatch(said('none'), /chars (des deux camps|adverses)/);
});

const ofMen = { genre: 'transport', players: { flights: [HIPS] }, seed: 'hl', side: 'red', difficulty: 'hard' };
const transport = play(orderWith(ofMen), flatland).after;
const withLimit = (change) => sentencesIn(transport).filter(({ values }) => values.beforeS).reduce((state, { id, values }) => (
  run(state, 'set_trigger', { sentenceId: id, values: { beforeS: change(values.beforeS) } })), transport);
const reasonsIn = (state) => {
  useLanguage('fr', JSON.parse(readFileSync('src/i18n/fr.json', 'utf8')));
  const store = { state, terrain: flatland };
  return [reasonsNow(store, null, state.meta.generator.summary.objective.why),
    ...groups(state).map((group) => reasonsNow(store, group, group.meta?.why ?? []))].flat().map(whyText).join('\n');
};

test('a limit that somebody takes out of the sentence is told nowhere any more', () => {
  const free = withLimit(() => null), { lift } = free.meta.generator.summary;
  const byS = clock(free).startS + lift.byS, hour = hourText(byS);
  assert.deepEqual([limitOf(transport, lift), limitOf(free, lift), told(free).byS], [lift.byS, null, null]);
  assert.ok(briefing(transport, 'fr').includes(`, avant ${frenchHour(byS)}.`));
  assert.doesNotMatch(briefing(free, 'fr'), /avant \d/);
  assert.match(briefing(free, 'fr'), /\nEmmener 16 fantassins à la dépose, en [^,\n]*\.\n/);
  assert.ok(reasonsIn(transport).includes(hour) && !reasonsIn(free).includes(`avant ${hour}`));
});

test('a limit put back past the patrol: its reason gives its hour, and does not say that the men have had theirs', () => {
  const back = withLimit((beforeS) => beforeS + 1200), { lateS } = back.meta.generator.summary.lift;
  assert.ok(lateS < told(back).byS, 'the patrol is there first');
  assert.match(reasonsIn(back), new RegExp(`À portée de la dépose vers ${hourText(clock(back).startS + lateS)}`));
  assert.doesNotMatch(reasonsIn(back), /une fois l’heure des hommes passée/);
});
