/**
 * What a request may cost, and what it has cost at most. What an answer may hold is settled before it is asked for, so that the limit is
 * never passed; a turn whose end nobody knows counts in full. What the cache of the service spares is not counted. No DOM.
 */
import { MOST_TOKENS as MOST_IN_ALL } from './choices.js';
import { MOST_TOKENS, dollarsOf, modelOf } from './claude.js';

/** JSON and English hold more letters than that in a token: what goes out is never larger than what it is taken for. */
const LETTERS_A_TOKEN = 2;
/** What a turn that works needs at least, what it takes to conclude, and what the results of a turn come to. */
const TO_WORK = 800, TO_CONCLUDE = 400, RESULTS = 2000;

/**
 * @param {{ model: string, limit: number }} choices  in dollars; in tokens for a model whose price the page does not know
 * @returns {{ next: (letters: number, mustConclude: boolean) => { most: number, isLast: boolean } | null, pay: (usage: object) => void,
 *   payInFull: () => void, readonly spent: { dollars: number | null, tokens: number } }}
 *   `next`: how many tokens the next answer may have, and whether it has to be the last one; null when there is no room for it
 */
export function createPurse({ model, limit }) {
  const isPriced = Boolean(modelOf(model).price), most = isPriced ? limit : MOST_IN_ALL;
  const costOf = (usage) => (isPriced ? dollarsOf(model, usage) : usage.input + usage.output);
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
    pay(usage) {
      last = { letters: asked?.letters ?? 0, input: usage.input, output: usage.output };
      pay(usage);
    },
    /** The turn that was asked for never came back whole: it may have been billed all the same. */
    payInFull() {
      if (asked) pay({ input: asked.input, written: asked.input, output: asked.output });
    },
    get spent() { return { dollars: isPriced ? spent : null, tokens }; },
  };
}

/** For who sets no limit: an answer may be as long as it can. */
export const openPurse = { next: (_, mustConclude) => ({ most: MOST_TOKENS, isLast: mustConclude }), pay() {}, payInFull() {},
  spent: { dollars: null, tokens: 0 } };
