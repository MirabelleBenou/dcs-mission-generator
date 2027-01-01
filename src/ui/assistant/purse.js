/**
 * What a request may cost, and what it has cost at most. What an answer may hold is settled before it is asked for, so that the limit is
 * never passed; a turn whose end nobody knows counts in full. What the cache of the service spares is not counted. No DOM.
 */
import { LIMITS, MOST_TOKENS as MOST_IN_ALL } from './choices.js';
import { MOST_TOKENS, dollarsAt, modelOf } from './claude.js';

/** JSON and English hold more letters than that in a token: what goes out is never larger than what it is taken for. */
const LETTERS_A_TOKEN = 2;
/** What a turn that works needs at least, what it takes to conclude, each with what it thinks first, and the results of a turn. */
const TO_WORK = 3000, TO_CONCLUDE = 1500, RESULTS = 2000;
/** A first request on a mission of some size: what the settings count on. */
const USUAL_LETTERS = 34000;

/**
 * @param {{ model: string, limit: number, price?: object | null }} choices  `limit`: in dollars; without a price, tokens are counted
 * @returns {{ next: (letters: number, mustConclude: boolean) => { most: number, isLast: boolean } | null,
 *   pay: (usage: object, letters?: number) => void, payInFull: () => void, readonly spent: { dollars: number | null, tokens: number } }}
 *   `next`: how many tokens the next answer may have, and whether it has to be the last one; null when there is no room for it
 *   `pay`: `letters`, those of the answer: what it weighs when it goes back is known, and not guessed from them
 */
export function createPurse({ model, limit, price = modelOf(model).price }) {
  const isPriced = Boolean(price), most = isPriced ? limit : MOST_IN_ALL;
  const costOf = (usage) => (isPriced ? dollarsAt(price, usage) : usage.input + usage.output);
  let spent = 0, tokens = 0, last = null, asked = null;
  const pay = (usage) => {
    spent += costOf(usage);
    tokens += usage.input + usage.output;
    asked = null;
  };
  return {
    next(letters, mustConclude) {
      const fresh = Math.ceil((letters - (last?.letters ?? 0)) / LETTERS_A_TOKEN), input = last ? last.input + last.output + fresh : fresh;
      const left = most - spent - costOf({ input, written: input, output: 0 });
      // one more token is paid as it is written, and again when it is read at the next turn
      const one = (output, more) => (costOf({ input: input + more, output }) - costOf({ input, output: 0 })) / 1000;
      const end = costOf({ input: input + RESULTS, output: TO_CONCLUDE });
      const toWork = mustConclude ? 0 : Math.floor((left - end) / one(1000, 1000)), toEnd = Math.floor(left / one(1000, 0));
      const isLast = toWork < TO_WORK, output = Math.min(MOST_TOKENS, isLast ? toEnd : toWork);
      if (output < (isLast ? TO_CONCLUDE : TO_WORK)) return null;
      asked = { letters, input, output };
      return { most: output, isLast };
    },
    pay(usage, letters = 0) {
      last = { letters: (asked?.letters ?? 0) + letters, input: usage.input, output: usage.output };
      pay(usage);
    },
    /** The turn that was asked for never came back whole: it may have been billed all the same. */
    payInFull() {
      if (asked) pay({ input: asked.input, written: asked.input, output: asked.output });
    },
    get spent() { return { dollars: isPriced ? spent : null, tokens }; },
  };
}

/** Is there room for a turn that does something, and for the one that says it? @param {{ most: number, isLast: boolean } | null} room */
export const isUseful = (room) => room !== null && !room.isLast;

/** The lowest limit under which a request does something, or null when none is enough. @param {string} model @param {number} [letters] */
export const leastLimit = (model, letters = USUAL_LETTERS) => LIMITS.find((limit) => isUseful(createPurse({ model, limit })
  .next(letters, false))) ?? null;

/** A turn as they usually are: the tokens that he writes, the letters that come on top of what goes out, and those of a token. */
const USUAL_TURN = { output: 1500, letters: 6000, perToken: 3.2 }, MANY = 12;

/**
 * About how many times he can look or change something before he has to conclude.
 * @param {string} model @param {number} limit @param {number} [start]  letters of the first turn
 */
export function turnsWithin(model, limit, start = USUAL_LETTERS) {
  const purse = createPurse({ model, limit }), { output, letters, perToken } = USUAL_TURN;
  let turns = 0;
  for (let all = start, before = 0; turns < MANY && isUseful(purse.next(all, false)); before = all, all += letters, turns++)
    purse.pay({ input: Math.ceil(all / perToken), written: Math.ceil((all - before) / perToken), output }, letters / 2);
  return turns;
}

/** For who sets no limit: an answer may be as long as it can. */
export const openPurse = { next: (_, mustConclude) => ({ most: MOST_TOKENS, isLast: mustConclude }), pay() {}, payInFull() {},
  spent: { dollars: null, tokens: 0 } };
