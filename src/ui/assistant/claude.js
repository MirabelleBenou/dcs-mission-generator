/**
 * The Claude API, called from the page itself. The only file that knows its address, its words and its prices; a service of the Ready Room
 * would take its place here. What is given is given: `fetch` and the time come from outside, and the key is asked for at each call, put in
 * its header and nowhere else. No DOM.
 *
 * @typedef {{ input: number, output: number }} Spent   tokens; what was read from the cache counts as read
 */

export const ADDRESS = 'https://api.anthropic.com/v1/messages';
export const KEY_PAGE = 'https://platform.claude.com/settings/keys';
const VERSION = '2023-06-01';
const MOST_TOKENS = 8000;
const PER_MILLION = 1e6;

/** Dollars for a million tokens; `upTo`: beyond that many in one request, the price is another one, that the page does not know. */
export const MODELS = [
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', price: { input: 2, output: 10 } },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', price: { input: 0.1, output: 0.5, upTo: 100000 } },
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', price: null },
];
export const modelOf = (id) => MODELS.find((model) => model.id === id) ?? MODELS[0];

/** Why there is no answer: `assistant.error.<code>` says it. Never the text of the service, and never what was sent. */
export class ServiceError extends Error {
  /** @param {string} code @param {object} [params] */
  constructor(code, params = {}) {
    super(code);
    Object.assign(this, { name: 'ServiceError', code, params });
  }
}

/** What the service answers, in our words. */
const BY_STATUS = { 400: 'BAD_REQUEST', 401: 'BAD_KEY', 403: 'NOT_ALLOWED', 404: 'NO_MODEL', 413: 'TOO_LONG', 429: 'TOO_MANY',
  529: 'BUSY' };
const COMES_BACK = ['TOO_MANY', 'BUSY'];
const WAITS_S = [2, 6, 15];
const LONGEST_WAIT_S = 60;

/**
 * @param {{ fetch: typeof fetch, keyOf: () => string | null, modelId: () => string,
 *   wait: (ms: number, signal?: AbortSignal) => Promise<void>, onWait?: (seconds: number) => void }} parts
 * @returns {{ send: (request: { system: string, tools: object[], messages: object[], isLast: boolean, signal?: AbortSignal })
 *   => Promise<{ content: object[], stopReason: string, usage: Spent }> }}
 */
export function claudeService({ fetch: call, keyOf, modelId, wait, onWait = () => {} }) {
  async function once({ system, tools, messages, isLast, signal }) {
    const key = keyOf();
    if (!key) throw new ServiceError('NO_KEY');
    const body = JSON.stringify({ model: modelId(), max_tokens: MOST_TOKENS, system: [{ type: 'text', text: system, ...KEPT }], tools,
      tool_choice: { type: isLast ? 'none' : 'auto' }, messages: withMark(messages) });
    let response;
    try {
      response = await call(ADDRESS, { method: 'POST', body, signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': VERSION,
          'anthropic-dangerous-direct-browser-access': 'true' } });
    } catch {
      throw new ServiceError(signal?.aborted ? 'STOPPED' : 'NETWORK');
    }
    if (!response.ok) throw new ServiceError(BY_STATUS[response.status] ?? (response.status >= 500 ? 'BUSY' : 'BAD_REQUEST'),
      { status: response.status, afterS: Number(response.headers.get('retry-after')) || null });
    try {
      return read(await response.json());
    } catch (error) {
      if (error instanceof ServiceError) throw error;
      throw new ServiceError(signal?.aborted ? 'STOPPED' : 'NOT_READ');
    }
  }

  return {
    async send(request) {
      for (let tried = 0; ; tried++) {
        try {
          return await once(request);
        } catch (error) {
          const { code, params } = error, seconds = params?.afterS ?? WAITS_S[tried];
          if (!COMES_BACK.includes(code) || tried >= WAITS_S.length || seconds > LONGEST_WAIT_S) throw error;
          onWait(seconds);
          await wait(seconds * 1000, request.signal);
          if (request.signal?.aborted) throw new ServiceError('STOPPED');
        }
      }
    },
  };
}

/** What comes before is the same at the next call: the service keeps it, and reads it again for less. */
const KEPT = { cache_control: { type: 'ephemeral' } };
function withMark(messages) {
  const last = messages.at(-1), blocks = last.content;
  return [...messages.slice(0, -1), { ...last, content: [...blocks.slice(0, -1), { ...blocks.at(-1), ...KEPT }] }];
}

function read({ content, stop_reason: stopReason, usage = {} }) {
  if (!Array.isArray(content)) throw new ServiceError('NOT_READ');
  const count = (...names) => names.reduce((sum, name) => sum + (Number(usage[name]) || 0), 0);
  return { content, stopReason,
    usage: { input: count('input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'), output: count('output_tokens') } };
}

/** At most so many dollars, or null when the page does not know the price: what the cache spares is not counted. @param {Spent} spent */
export function dollarsOf(modelName, { input, output }, largest = 0) {
  const { price } = modelOf(modelName);
  return price && !(price.upTo && largest > price.upTo) ? (input * price.input + output * price.output) / PER_MILLION : null;
}
