/**
 * The questions that the page asks of the Ready Room that serves it. None of them throws: an answer is `{ ok: true, value }` or
 * `{ ok: false, why }`, and the screen has a sentence for each `why`.
 */

/** Longer than this, nobody waits any more. A file takes its time. */
const ANSWER_MS = 15000;
const FILE_MS = 90000;
const WHY = { 401: 'signedOut', 403: 'forbidden', 404: 'gone', 409: 'full', 413: 'tooBig', 422: 'refused' };

/**
 * @typedef {'signedOut'|'forbidden'|'gone'|'full'|'tooBig'|'refused'|'offline'|'other'} Why
 * @typedef {{ ok: true, value: any } | { ok: false, why: Why }} Answer
 * @typedef {import('./address.js').Session} Session
 *
 * @typedef {Object} Client
 * @property {(session: Session) => Promise<Answer>} context
 * @property {(session: Session) => Promise<Answer>} deposits
 * @property {(from: string, to: string) => Promise<Answer>} sessions   the days as 'YYYY-MM-DD'
 * @property {() => Promise<Answer>} wing
 * @property {(session: Session, file: { kind: string, name: string, content: string | Uint8Array }) => Promise<Answer>} add
 * @property {(id: string, file: { name: string, content: string | Uint8Array }) => Promise<Answer>} replace
 */

/** @param {typeof globalThis.fetch} ask @returns {Client} */
export function clientOf(ask) {
  async function answerTo(address, options = {}, waitMs = ANSWER_MS) {
    let response;
    try {
      response = await ask(address, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(waitMs), ...options });
    } catch {
      return { ok: false, why: 'offline' };
    }
    if (!response.ok) return { ok: false, why: WHY[response.status] ?? 'other' };
    try {
      return { ok: true, value: await response.json() };
    } catch {
      return { ok: false, why: 'other' };                       // a page in the place of an answer
    }
  }
  const send = (method, address, content) => answerTo(address, { method, body: content,
    headers: { 'Content-Type': typeof content === 'string' ? 'application/json' : 'application/octet-stream' } }, FILE_MS);
  return {
    context: session => answerTo(`${addressOf(session)}/contexte`),
    deposits: session => answerTo(`${addressOf(session)}/depots`),
    sessions: (from, to) => answerTo(`/api/events?${new URLSearchParams({ from, to })}`),
    wing: () => answerTo('/outils/wing-config.json'),
    add: (session, { kind, name, content }) =>
      send('POST', `${addressOf(session)}/depots?${new URLSearchParams({ kind, nom: name })}`, content),
    replace: (id, { name, content }) => send('PUT', `/api/depots/${encodeURIComponent(id)}?${new URLSearchParams({ nom: name })}`, content),
  };
}

const addressOf = ({ event_id, occ_date }) => `/api/events/${encodeURIComponent(event_id)}/occurrences/${encodeURIComponent(occ_date)}`;
