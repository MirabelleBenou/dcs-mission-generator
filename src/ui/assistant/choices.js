/** Who answers, which model, and how much a request may cost: what the device remembers of them. Never the key. No DOM. */
import { MODELS, dollarsOf, modelOf } from './claude.js';

const PLACE = 'assistant_v1';
export const WAYS = ['key', 'paste'];
/** Dollars for one request. */
export const LIMITS = [0.1, 0.25, 0.5, 1, 2];
/** For a model whose price the page does not know, tokens. */
export const MOST_TOKENS = 200000;
const FIRST = { way: 'key', model: MODELS[0].id, limit: 0.5 };

const IS_KNOWN = { way: (way) => WAYS.includes(way), model: (id) => MODELS.some((model) => model.id === id),
  limit: (dollars) => LIMITS.includes(dollars) };

/** @param {Storage | null} storage */
export function createChoices(storage) {
  let now = { ...FIRST };
  try {
    const kept = JSON.parse(storage?.getItem(PLACE) ?? '{}') ?? {};
    Object.keys(FIRST).filter((name) => IS_KNOWN[name](kept[name])).forEach((name) => { now[name] = kept[name]; });
  } catch {
    // what cannot be read counts for nothing
  }
  return {
    get: () => now,
    set(changes) {
      now = { ...now, ...changes };
      try {
        storage?.setItem(PLACE, JSON.stringify(now));
      } catch {
        // it lasts as long as the page
      }
    },
  };
}

/** Is a request at its limit? It then concludes with what it has. @param {{ model: string, limit: number }} choices */
export function isTooMuch({ model, limit }, { input, output, largest }) {
  const dollars = modelOf(model).price && dollarsOf(model, { input, output }, largest);
  return dollars === null ? input + output >= MOST_TOKENS : dollars >= limit;
}
