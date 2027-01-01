/**
 * One request and what follows: the model asks for tools, they run on the draft, it goes on, until it answers in words. The mission is not
 * known here. When it breaks or is stopped, nothing is left of the request: neither the draft nor the conversation has moved. No DOM.
 *
 * @typedef {Object} Answer
 * @property {import('./draft.js').Draft} draft
 * @property {string} say        its words, as plain text
 * @property {{ op: string, error: { code: string, params: object } }[]} refused   what the core would not do on the way
 * @property {'turns' | 'cost' | 'cut' | null} short   why it ends before its time
 * @property {{ input: number, output: number, turns: number }} spent
 */
import { ServiceError } from './claude.js';
import { requestText, resultText, systemText } from './prompt.js';
import { isUseful, leastLimit, openPurse } from './purse.js';
import { missionSummary } from './summary.js';
import { isChanged } from './draft.js';
import { runTool, toolList } from './tools.js';

export const MOST_TURNS = 12;
/** What is sent again at each turn: past that, the oldest requests are forgotten. */
const MOST_KEPT = 160000;

/** The first message of a request: what is asked, and the mission as it stands. */
function opening(request, draft, env, news) {
  const summary = missionSummary({ state: draft.state, ...env }, { isFresh: draft.isFresh && !isChanged(draft) });
  return [{ role: 'user', content: [{ type: 'text', text: requestText(request, summary, { news }) }] }];
}

const lettersWith = (own, env) => lettersOf([systemText(), toolList(env), own]);

/** What the first turn of a request on this mission sends, before anything is written in it: what the lowest limit is counted on. */
export const openingLetters = (draft, env) => lettersWith(opening('', draft, env, ''), env);

/**
 * @param {{ send: Function }} service  as `claudeService` gives it
 * @returns {{ ask: (request: object) => Promise<Answer>, forget: () => void }}
 */
export function createTalk(service) {
  /** @type {object[][]} the messages of each request */
  let exchanges = [];

  /**
   * @param {{ request: string, draft: import('./draft.js').Draft, env: import('./order.js').Env, news?: string, signal?: AbortSignal,
   *   purse?: ReturnType<typeof import('./purse.js').createPurse>, model?: string, onDoing?: (doing: object) => void,
   *   pause?: () => Promise<void> }} asked
   *   `model`: for the whole request, for what one thought means nothing to another
   *   `purse`: what it may cost; it knows what was spent, even when nothing comes of the request
   *   `pause`: gives the page its turn between two calls, for a draw takes a while
   */
  async function ask({ request, draft, env, news = '', signal, purse = openPurse, model, onDoing = () => {}, pause = async () => {} }) {
    const own = opening(request, draft, env, news);
    const system = systemText(), tools = toolList(env), refused = [], spent = { input: 0, output: 0, turns: 0 };
    let now = draft, short = null;
    const done = (say) => {
      exchanges = kept([...exchanges, finished(own)]);
      return { draft: now, say, refused, short, spent };
    };
    // from here on, nothing of what goes out changes but what is added at its end: what the model thought holds for that alone
    const before = withinReach(exchanges, (some) => isUseful(purse.next(lettersOf([system, tools, some, own]), false)));
    // the very amount that the settings say, unless what is written here is long enough to raise it
    if (!before) throw new ServiceError('LIMIT_TOO_LOW', { dollars: leastLimit(model, lettersWith(own, env)) });
    for (let turn = 1; ; turn++) {
      const messages = [...before, ...own], room = purse.next(lettersOf([system, tools, messages]), turn === MOST_TURNS);
      // not even a last word is left: it ends there, with what was done so far
      if (!room) {
        short = 'cost';
        return done('');
      }
      const { most, isLast } = room;
      if (isLast) short = turn === MOST_TURNS ? 'turns' : 'cost';
      const { content, stopReason, usage } = await paid(service.send({ system, tools, messages, isLast, model, most, signal }), purse);
      if (signal?.aborted) throw new ServiceError('STOPPED');
      spent.input += usage.input;
      spent.output += usage.output;
      spent.turns = turn;
      if (stopReason === 'refusal') throw new ServiceError('REFUSED');
      const calls = content.filter(({ type }) => type === 'tool_use'), say = wordsIn(content), isCut = stopReason === 'max_tokens';
      const back = worthSaying(content);
      own.push({ role: 'assistant', content: back.length ? back : SAID_NOTHING });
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

/** What is known to be billed, and what may be: an answer that was on its way when the line went dead. */
async function paid(sending, purse) {
  try {
    const answer = await sending;
    purse.pay(answer.usage, lettersOf(answer.content));
    return answer;
  } catch (error) {
    if (['STOPPED', 'NETWORK', 'NOT_READ'].includes(error.code)) purse.payInFull();
    throw error;
  }
}

const CUT = { refused: 'CUT', says: 'Your answer was too long and was cut: this call did not run. Do less at a time.' };
const resultOf = ({ id, name }, answer, isError) => ({ type: 'tool_result', tool_use_id: id, content: resultText(name, answer),
  ...(isError && { is_error: true }) });

/** What it says for the user, and nothing of what it thinks. */
const wordsIn = (content) => content.filter(({ type }) => type === 'text').map(({ text }) => String(text)).join('\n').trim();

/** What was refused and then done in another way is no news for the user. */
export function forgetRefused(refused, { name, input }) {
  const done = name === 'draw_mission' ? ['draw_mission'] : name === 'start_again' ? refused.map(({ op }) => op)
    : (input?.operations ?? []).map(({ op }) => op);
  for (let i = refused.length - 1; i >= 0; i--) if (done.includes(refused[i].op)) refused.splice(i, 1);
}

const lettersOf = (value) => JSON.stringify(value).length;

/**
 * The messages of the former requests that leave room for this one, without the oldest ones if they have to go; the last one stays, for
 * « further » means something after it. Null when there is no room even so.
 */
function withinReach(exchanges, holds) {
  for (let from = 0; from < Math.max(1, exchanges.length); from++) {
    const some = exchanges.slice(from).flat();
    if (holds(some)) return some;
  }
  return null;
}

/** What it thinks, in clear or not. */
const THOUGHTS = ['thinking', 'redacted_thinking'];
const SAID_NOTHING = [{ type: 'text', text: '…' }];
const isThought = (block) => THOUGHTS.includes(block?.type), isBlank = ({ type, text }) => type === 'text' && !text.trim();

/**
 * All that he said, as it came, but a text without a word: the service gives some before a call, and refuses them when they come back.
 * Between two thoughts nothing moves, for they hold one after the other.
 */
function worthSaying(content) {
  const isInside = (i) => isThought(content.slice(0, i).findLast((block) => !isBlank(block)))
    && isThought(content.slice(i + 1).find((block) => !isBlank(block)));
  return content.filter((block, i) => !isBlank(block) || isInside(i));
}

/**
 * A request that is over, as it goes out with the next one: without what the model thought, which only holds for the same tools, the same
 * model and the same beginning. Every call keeps its result, and the last word is the model's.
 */
function finished(messages) {
  const whole = messages.map(({ role, content }) => {
    if (role !== 'assistant') return { role, content };
    const said = content.filter((block) => !isThought(block) && !isBlank(block));
    return { role, content: said.length ? said : SAID_NOTHING };
  });
  return whole.at(-1).role === 'assistant' ? whole : [...whole, { role: 'assistant', content: SAID_NOTHING }];
}

function kept(exchanges) {
  let from = 0;
  while (from < exchanges.length - 1 && lettersOf(exchanges.slice(from)) > MOST_KEPT) from++;
  return exchanges.slice(from);
}
