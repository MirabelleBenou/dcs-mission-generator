/** « Entraînement », among the kinds of mission: the flights of the mission that is open, against another enemy. */
import { hasGround } from '../../core/ground.js';
import { groups } from '../../core/views.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { note, section } from '../kit.js';
import { givenLines, keepsOf, trainingFields, trainingOutput } from '../training.js';
import { composition } from '../words.js';

/** There is something to train for once the generator has drawn the mission. */
export const canTrain = ({ store, terrain }) => Boolean(store) && trainingOutput.missing({ store, terrain }) !== 'output.training.none';

/**
 * @param {import('../app.js').App} app
 * @param {{ around: 'same'|'twin', easier: boolean, made?: { told: string, refused: object[] } }} training  `made`: the last one given
 * @param {(changes: Object) => void} set
 * @returns {Node[]} what comes under the choice of the kind of mission
 */
export function trainingParts(app, training, set) {
  if (!hasGround(app.terrain)) return [note(t(app.terrain ? 'output.training.noGround' : 'output.training.terrain'))];
  const { [training.around]: keeps } = keepsOf(app), all = groups(app.store.state);
  const flights = keeps.flights.map(id => all.find(group => group.id === id)), byAi = flights.filter(({ players }) => !players);
  return [...trainingFields(app, training, set), training.made && el('div', { role: 'status' }, ...givenLines(training.made)),
    castPart('order.players', flights.filter(({ players }) => players), note(t('training.flights'))),
    byAi.length > 0 && castPart('training.byAi', byAi)]
    .filter(Boolean);
}

/** They come as they are: nothing of them is to choose here. */
function castPart(key, flights, ...more) {
  const lineOf = flight => el('p', {}, el('b', {}, flight.name), ` ${composition(flight)}`);
  return section({ id: `training.${key}`, title: t(key), summary: flights.map(composition).join(', '),
    body: [...flights.map(lineOf), ...more] });
}
