/**
 * The two or three sentences that suit what the generator drew: an ambush, reinforcements, the end of the mission. They are only offered;
 * nothing is written until somebody asks for one.
 */
import { Refusal } from '../refusal.js';
import { sentencesOf } from './ours.js';
import { problemsOf } from './check.js';
import { completeValues } from './recipes.js';
import { happens, startOf } from './starts.js';

const MOST = 3;
/** By genre, from the one that suits it best. The end of the mission closes each list, but that of the transport. */
const BY_GENRE = {
  strike: ['ambush', 'reactToLosses', 'playerNear', 'reinforceAtTime'],
  support: ['reinforceMaybe', 'ambush', 'playerNear', 'reinforceAtTime'],
  interdiction: ['ambush', 'reinforceMaybe', 'playerNear'],
  airDefence: ['playerNear', 'reactToLosses', 'reinforceMaybe'],
  transport: ['reinforceMaybe', 'playerNear', 'ambush'],
};
const LAST = 'endMission';

/**
 * @param {{ state: object, tables: object }} ctx
 * @param {import('./starts.js').Wish} wish
 * @returns {{ recipe: string, values: object }[]}  those that are not in the mission yet, each true as it stands; none without a draw
 */
export function proposalsFor(ctx, wish) {
  const { generator } = ctx.state.meta;
  if (!generator) return [];
  // no sentence ends a mission when men are on the ground: that it is a success is told by the one that carries them
  const isCarried = generator.order?.genre === 'transport',
    wanted = [...(isCarried ? [] : [LAST]), ...(BY_GENRE[generator.order?.genre] ?? BY_GENRE.strike)],
    there = new Set(sentencesOf(ctx.state, ctx.tables).map(({ recipe }) => recipe)),
    room = MOST - wanted.filter((recipe) => there.has(recipe)).length;
  // who a flight is sent against is there when it comes, awake
  const spare = [generator.summary?.package?.flights ?? []].flat().flatMap((flight) => flight?.targetId ?? []),
    found = [];
  for (const recipe of wanted) {
    if (found.length >= room) break;
    const proposal = !there.has(recipe) && ready(ctx, recipe, { ...wish, spare });
    if (!proposal) continue;
    found.push(proposal);
    spare.push(proposal.values.spawnId, proposal.values.groupId);
  }
  return found.sort((a, b) => (a.recipe === LAST) - (b.recipe === LAST));
}

/**
 * The sentence with what it starts from, when there is nothing to say against it and it comes about for somebody. Its group waits only once
 * it is written.
 */
function ready(ctx, recipe, wish) {
  const { values } = startOf(ctx, recipe, wish),
    complete = values && completeOrNull(ctx, recipe, values);
  if (!complete) return null;
  const problems = problemsOf(ctx.state, { recipe, values: complete, made: { keys: {} } });
  if (problems.some(({ code }) => code !== 'THERE_AT_ONCE') || !happens(ctx, complete, wish)) return null;
  return { recipe, values };
}

/** What the core would refuse is not offered. */
function completeOrNull(ctx, recipe, values) {
  try {
    return completeValues(ctx, recipe, values);
  } catch (error) {
    if (error instanceof Refusal) return null;
    throw error;
  }
}
