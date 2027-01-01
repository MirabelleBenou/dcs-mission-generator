/**
 * What the briefing says of the flights and the fights that are there for the eye alone: one sentence, and where the flights are heard.
 * They are in no list of flights, and in no file for another program.
 */
import { isLife, isLifeFlight, lifeOf, siteOfLife } from '../core/life.js';
import { groups } from '../core/views.js';

const DENSE = ['normal', 'rich'];

/** @returns {{ bases: string[], isDense: boolean, mhz: number[], isFighting: boolean }|null} */
export function lifeToldOf(state, side) {
  const all = groups(state).filter((group) => isLife(group)), { asked, sites = {} } = lifeOf(state) ?? {};
  const isFight = ({ meta }) => meta?.role === 'battles', isFighting = all.some(isFight);
  const flights = all.filter((group) => isLifeFlight(group) && !isFight(group) && group.side === side);
  if (!flights.length && !isFighting) return null;
  return {
    bases: [...new Set(flights.map((flight) => sites[siteOfLife(flight)]).filter(Boolean))],
    isDense: DENSE.includes(asked?.level),
    mhz: [...new Set(flights.map(({ frequencyMhz }) => frequencyMhz).filter(Boolean))].sort((a, b) => a - b),
    isFighting,
  };
}

export function lifeLines({ life }, words) {
  if (!life) return [];
  const { bases, isDense, mhz, isFighting } = life, around = words.list(bases);
  const heard = mhz.length ? words.say('situation.life.heard', { mhz: words.list(mhz.map((one) => `${words.number(one, 3)} MHz`)) }) : '';
  const traffic = bases.length ? [words.say(isDense ? 'situation.life.dense' : 'situation.life.some', { bases: around }), heard] : [];
  const said = [...traffic, isFighting && words.say('situation.life.fights')].filter(Boolean);
  return said.length ? [['situation.life', said.join(' ')]] : [];
}
