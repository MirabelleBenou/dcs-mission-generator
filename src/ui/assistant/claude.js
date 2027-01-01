/**
 * The Claude API, called from the page itself. The only file that knows its address, its words and its prices; a service of the Ready Room
 * would take its place here. What is given is given: `fetch` and the time come from outside, and the key is asked for at each call, put in
 * its header and nowhere else. No DOM.
 *
 * @typedef {{ input: number, output: number, written?: number }} Spent   tokens; what was read from the cache counts as read; `written`:
 *   those of `input` that the service put in its cache
 */

export const ADDRESS = 'https://api.anthropic.com/v1/messages';
export const KEY_PAGE = 'https://platform.claude.com/settings/keys';
const VERSION = '2023-06-01';
/** What one answer may hold, with what the model thinks before it speaks. */
export const MOST_TOKENS = 16000;
const PER_MILLION = 1e6;
/** What is put in the cache costs a quarter more than what is read. */
const TO_WRITE = 1.25;
/** An answer is a few lists one in the other: past that, it is none. */
const DEEPEST = 60;

/**
 * Dollars for a million tokens; `beyond`: those of a call that reads more than so many. `price: null` is for a model whose price is not
 * known: tokens are then the limit.
 */
export const MODELS = [
  { id: 'claude-sonnet-5-6', name: 'Claude Sonnet 5.6', price: { input: 2, output: 10 } },
  { id: 'claude-haiku-5-5', name: 'Claude Haiku 5.5', price: { input: 0.1, output: 0.5,
    beyond: { tokens: 100000, input: 0.5, output: 2.5 } } },
  { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', price: { input: 4, output: 20 } },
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
 * @returns {{ send: (request: { system: string, tools: object[], messages: object[], isLast: boolean, model?: string, most?: number,
 *   signal?: AbortSignal })
 *   => Promise<{ content: object[], stopReason: string, usage: Spent }> }}  `model`: that of the whole request, whatever is chosen
 *   meanwhile; `content` as it came, for what the model thought goes back to it untouched
 */
export function claudeService({ fetch: call, keyOf, modelId, wait, onWait = () => {} }) {
  async function once({ system, tools, messages, isLast, model = modelId(), most = MOST_TOKENS, signal }) {
    const key = keyOf();
    if (!key) throw new ServiceError('NO_KEY');
    const body = JSON.stringify({ model, max_tokens: most, system: [{ type: 'text', text: system, ...KEPT }], tools,
      tool_choice: { type: isLast ? 'none' : 'auto' }, messages: withMark(messages) });
    let response;
    try {
      response = await call(ADDRESS, { method: 'POST', body, signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
        redirect: 'error',                                      // the key goes to this address, and to no other that it would name
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': VERSION,
          'anthropic-dangerous-direct-browser-access': 'true' } });
    } catch {
      throw new ServiceError(signal?.aborted ? 'STOPPED' : 'NETWORK');
    }
    if (!response.ok) throw new ServiceError(await codeOf(response),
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

/** A key that holds for a whole organization has to say for which workspace it asks: only the text of the service tells it apart. */
async function codeOf(response) {
  const { status } = response;
  if (status === 400 && /workspace/i.test(await response.text().catch(() => ''))) return 'NO_WORKSPACE';
  return BY_STATUS[status] ?? (status >= 500 ? 'BUSY' : 'BAD_REQUEST');
}

/** What comes before is the same at the next call: the service keeps it, and reads it again for less. */
const KEPT = { cache_control: { type: 'ephemeral' } };
function withMark(messages) {
  const last = messages.at(-1), blocks = last.content;
  return [...messages.slice(0, -1), { ...last, content: [...blocks.slice(0, -1), { ...blocks.at(-1), ...KEPT }] }];
}

const isText = (value) => typeof value === 'string';
/** A block that is not what the service gives is no answer: nothing further on has to wonder. */
const isBlock = (block) => typeof block === 'object' && block !== null && isText(block.type)
  && (block.type !== 'text' || isText(block.text))
  && (block.type !== 'tool_use' || (isText(block.id) && isText(block.name) && typeof (block.input ?? {}) === 'object'));

/** Is a value no deeper than so many lists one in the other? Without going down into it one call after the other. */
export function isShallow(value) {
  let level = [value];
  for (let deep = 0; level.length; deep++) {
    if (deep > DEEPEST) return false;
    level = level.filter((one) => typeof one === 'object' && one !== null).flatMap((one) => Object.values(one));
  }
  return true;
}

function read(answer) {
  const { content, stop_reason: stopReason, usage } = answer ?? {};
  if (!Array.isArray(content) || !isShallow(content) || !content.every(isBlock)) throw new ServiceError('NOT_READ');
  const count = (...names) => names.reduce((sum, name) => sum + (Number(usage?.[name]) || 0), 0);
  return { content, stopReason,
    usage: { input: count('input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'), output: count('output_tokens'),
      written: count('cache_creation_input_tokens') } };
}

/** What one call costs at most, in dollars; null when the price is not known. @param {object | null} price @param {Spent} usage */
export function dollarsAt(price, { input, output, written = 0 }) {
  if (!price) return null;
  const { input: read, output: said } = price.beyond && input > price.beyond.tokens ? price.beyond : price;
  return ((input + written * (TO_WRITE - 1)) * read + output * said) / PER_MILLION;
}
export const dollarsOf = (modelId, usage) => dollarsAt(modelOf(modelId).price, usage);
