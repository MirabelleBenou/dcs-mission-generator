/**
 * One request and what follows: the model asks for tools, they run on the draft, it goes on, until it answers in words. The mission is not
 * known here. When it breaks or is stopped, nothing is left of the request: neither the draft nor the conversation has moved. No DOM.
 *
 * @typedef {Object} Answer
 * @property {import('./draft.js').Draft} draft
 * @property {string} say        its words, as plain text
 * @property {{ op: string, error: { code: string, params: object } }[]} refused   what the core would not do on the way
 * @property {'turns' | 'cost' | 'cut' | null} short   why it ends before its time
 * @property {import('./claude.js').Spent & { turns: number, largest: number }} spent
 */
import { ServiceError } from './claude.js';
import { MOST_RESULT, requestText, systemText } from './prompt.js';
import { missionSummary, written } from './summary.js';
import { isChanged } from './draft.js';
import { runTool, toolList } from './tools.js';

export const MOST_TURNS = 12;
/** What is sent again at each turn: past that, the oldest requests are forgotten. */
const MOST_KEPT = 160000;

/**
 * @param {{ send: Function }} service  as `claudeService` gives it
 * @returns {{ ask: (request: object) => Promise<Answer>, forget: () => void }}
 */
export function createTalk(service) {
  /** @type {object[][]} the messages of each request */
  let exchanges = [];

  /**
   * @param {{ request: string, draft: import('./draft.js').Draft, env: import('./order.js').Env, news?: string, signal?: AbortSignal,
   *   isTooMuch?: (spent: object) => boolean, onDoing?: (doing: object) => void, pause?: () => Promise<void> }} asked
   *   `pause`: gives the page its turn between two calls, for a draw takes a while
   */
  async function ask({ request, draft, env, news = '', signal, isTooMuch = () => false, onDoing = () => {}, pause = async () => {} }) {
    const summary = missionSummary({ state: draft.state, ...env }, { isFresh: draft.isFresh && !isChanged(draft) });
    const own = [{ role: 'user', content: [{ type: 'text', text: requestText(request, summary, { news }) }] }];
    const system = systemText(), tools = toolList(env), refused = [], spent = { input: 0, output: 0, turns: 0, largest: 0 };
    let now = draft, short = null;
    const done = (say) => {
      exchanges = kept([...exchanges, own]);
      return { draft: now, say, refused, short, spent };
    };
    for (let turn = 1; ; turn++) {
      const isLast = turn === MOST_TURNS || isTooMuch(spent);
      if (isLast) short = turn === MOST_TURNS ? 'turns' : 'cost';
      const { content, stopReason, usage } = await service.send({ system, tools, messages: [...exchanges.flat(), ...own], isLast, signal });
      spent.input += usage.input;
      spent.output += usage.output;
      spent.turns = turn;
      spent.largest = Math.max(spent.largest, usage.input);
      if (stopReason === 'refusal') throw new ServiceError('REFUSED');
      const calls = content.filter(({ type }) => type === 'tool_use'), say = wordsIn(content), isCut = stopReason === 'max_tokens';
      own.push({ role: 'assistant', content: content.length ? content : [{ type: 'text', text: '…' }] });
      if (!calls.length || isLast) {
        // a call that nobody answers would make the next request a wrong one
        if (calls.length) own.push({ role: 'user', content: calls.map((call) => resultOf(call, { stopped: true }, true)) });
        if (isCut) short = 'cut';
        return done(say);
      }
      const results = [];
      for (const call of calls) {
        await pause();
        if (signal?.aborted) throw new ServiceError('STOPPED');
        // an answer that was cut has a call that lacks its end
        if (isCut && call === calls.at(-1)) {
          results.push(resultOf(call, CUT, true));
          continue;
        }
        const ran = runTool(now, call, env);
        onDoing(ran.doing);
        now = ran.draft;
        if (ran.refused) refused.push(ran.refused);
        else if (!ran.isError) forgetRefused(refused, call);
        results.push(resultOf(call, ran.answer, ran.isError));
      }
      own.push({ role: 'user', content: results });
    }
  }

  return { ask, forget() { exchanges = []; } };
}

const CUT = { refused: 'CUT', says: 'Your answer was too long and was cut: this call did not run. Do less at a time.' };
const resultOf = ({ id }, answer, isError) => ({ type: 'tool_result', tool_use_id: id, content: written(answer, MOST_RESULT),
  ...(isError && { is_error: true }) });

/** What it says for the user, and nothing of what it thinks. */
const wordsIn = (content) => content.filter(({ type }) => type === 'text').map(({ text }) => String(text)).join('\n').trim();

/** What was refused and then done in another way is no news for the user. */
export function forgetRefused(refused, { name, input }) {
  const done = name === 'draw_mission' ? ['draw_mission'] : name === 'start_again' ? refused.map(({ op }) => op)
    : (input?.operations ?? []).map(({ op }) => op);
  for (let i = refused.length - 1; i >= 0; i--) if (done.includes(refused[i].op)) refused.splice(i, 1);
}

function kept(exchanges) {
  let from = 0;
  while (from < exchanges.length - 1 && JSON.stringify(exchanges.slice(from)).length > MOST_KEPT) from++;
  return exchanges.slice(from);
}
