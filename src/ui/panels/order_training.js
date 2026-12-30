/** « Entraînement », among the kinds of mission: the flights of the mission that is open, its main one first, against another enemy. */
import { mainFlightOf, teamOf } from '../../core/team.js';
import { groups } from '../../core/views.js';
import { el } from '../dom.js';
import { t } from '../i18n.js';
import { note, section } from '../kit.js';
import { keepsOf, trainingFields, trainingOutput } from '../training.js';
import { whyList } from '../why.js';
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
  const { made } = training, given = made && el('div', { role: 'status' }, el('p', { class: 'mg-good' }, made.told), whyList(made.refused));
  if (!app.terrain) return [note(t('output.training.terrain'))];
  const { [training.around]: keeps } = keepsOf(app), { state } = app.store, all = groups(state);
  const flights = keeps.flights.map(id => all.find(group => group.id === id)), main = mainFlightOf(teamOf(state, all), flights);
  const others = flights.filter(flight => flight !== main);
  return [...trainingFields(app, training, set), given || null, castPart('order.main', main ? [main] : []),
    others.length > 0 && castPart('order.support', others)].filter(Boolean);
}

/** They come as they are: nothing of them is to choose here. */
function castPart(key, flights) {
  const lineOf = flight => el('p', {}, el('b', {}, flight.name), ` ${composition(flight)}`,
    flight.players ? '' : `, ${t('order.crew.ai.short')}`);
  return section({ id: `training.${key}`, title: t(key), summary: flights.map(composition).join(', '),
    body: [...flights.map(lineOf), note(t('training.flights'))] });
}
