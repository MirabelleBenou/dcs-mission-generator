/**
 * What goes on between the user and the assistant: the requests, the answers, the proposal that waits, and the one thing that touches the
 * mission, « Apply ». No DOM: the panel draws what is here, the map shows `app.draft`.
 *
 * @typedef {Object} Entry   one thing of the thread
 * @property {'ask' | 'answer' | 'error' | 'paste'} kind
 * @property {string} [text]      what was asked, or the text to paste
 * @property {string} [say]       the words of the model
 * @property {import('./changes.js').Proposal | null} [proposal]  null when nothing changed
 * @property {'waiting' | 'old' | 'applied' | 'dropped' | 'lost'} [status]  of the proposal
 * @property {string} [why]       why it no longer holds
 * @property {string | null} [short]
 * @property {{ dollars: number | null, tokens: number } | null} [spent]
 * @property {string} [code]      of an error
 * @property {string} [request]   what to ask again
 */
import { createStore } from '../../core/store.js';
import { loadTables } from '../../core/tables.js';
import { freshOrder, newSeed } from '../panels/asked.js';
import { withUsual } from '../panels/usual.js';
import { refusalText } from '../refusals.js';
import { createSession } from '../session.js';
import { embeddedTexts, language, t } from '../i18n.js';
import { isTooMuch } from './choices.js';
import { ServiceError, claudeService, dollarsOf } from './claude.js';
import { proposalOf } from './changes.js';
import { attempt, draftOn, isChanged, onMission } from './draft.js';
import { NEWS, textToPaste } from './prompt.js';
import { readReply, runReply } from './reply.js';
import { missionSummary } from './summary.js';
import { createTalk } from './talk.js';

/**
 * @param {import('../app.js').App} app
 * @param {{ keyring: Object, choices: Object, fetch: typeof fetch, terrainReady: () => Promise<void>, pause: () => Promise<void>,
 *   wait: Function, show: (draft: import('./draft.js').Draft) => void, onApplied: (before: object | null) => void,
 *   freshState: (period: string, date: string | null) => object }} page  `freshState`: an empty mission of the map that is shown
 *   `terrainReady`: once it is there, or nobody waits for it any more; `show`: takes the map to what is proposed
 */
export function createDesk(app, { keyring, choices, fetch, terrainReady, pause, wait, show, onApplied, freshState }) {
  const listeners = [], tell = () => listeners.forEach((fn) => fn());
  const service = claudeService({ fetch, wait, keyOf: keyring.read, modelId: () => choices.get().model,
    onWait: (seconds) => doing(WAITING, { n: seconds }) });
  const talk = createTalk(service);
  /** @type {Entry[]} */
  let thread = [];
  /** @type {{ lines: { key: string, params: object }[], stop: () => void } | null} */
  let working = null;
  /** @type {import('./draft.js').Draft | null} the proposal that waits */
  let draft = null, news = '', spentInAll = 0, isApplying = false;

  const env = () => ({ terrain: app.terrain, tables: loadTables(), language: language(), newSeed, freshState,
    english: embeddedTexts('en') });
  const blank = () => {
    const { period, date } = withUsual(freshOrder());
    return freshState(period, date);
  };
  /** Where the next request starts from: what waits already, or the mission. */
  const now = () => draft ?? (app.store ? draftOn(app.store.state) : draftOn(blank(), true));

  function doing(key, params = {}) {
    if (!working) return;
    working.lines = [...working.lines.filter((line) => line.key !== WAITING), { key, params }];
    tell();
  }

  const add = (entry) => { thread = [...thread, entry]; };
  const mark = (status, why) => {
    thread = thread.map((entry) => (entry.status === 'waiting' ? { ...entry, status, why } : entry));
  };

  /** The proposal is what the map shows, and nothing but that: the mission is still that of the store. */
  function propose(next) {
    draft = next;
    if (!next) return app.setDraft(null);
    const store = createStore(next.state, { terrain: app.terrain, tables: loadTables() });
    return app.setDraft({ base: next.base, store, session: createSession({ store }) });
  }

  function answered({ draft: made, say, refused, short, spent }, { back = '' } = {}) {
    // the user may have changed the mission in the meantime
    const held = app.store && made.base !== app.store.state ? onMission(made, app.store.state, env()) : { ok: true, draft: made };
    if (!held.ok) {
      drop('lost', refusalText(held.error));
      return add({ kind: 'answer', say, short, spent, proposal: null, status: 'lost', why: refusalText(held.error) });
    }
    const next = held.draft, seen = now();
    const isProposal = isChanged(next) && next !== draft;
    if (next !== draft) {
      mark('old');
      propose(isChanged(next) ? next : null);
    }
    const proposal = isProposal || refused.length ? proposalOf(next, env(), refused, seen) : null;
    add({ kind: 'answer', say, short, spent, ...(proposal && { proposal }), ...(isProposal && { status: 'waiting' }) });
    if (back) add({ kind: 'paste', text: back, isBack: true });
    if (isProposal) queueMicrotask(() => draft === next && show(next));         // once the panel and the band have their size
    return undefined;
  }

  /** Whoever asks, and whatever breaks: the mission is not touched, and what waited still waits. */
  async function work(request, run) {
    if (working) return;
    const stopper = new AbortController();
    working = { lines: [], stop: () => stopper.abort() };
    add({ kind: 'ask', text: request });
    tell();
    try {
      if (!app.terrain) doing('assistant.terrain');
      await terrainReady(stopper.signal);
      if (stopper.signal.aborted) throw new ServiceError('STOPPED');
      await run(stopper.signal);
      news = '';
    } catch (error) {
      if (!(error instanceof ServiceError)) console.error(error);
      add({ kind: 'error', code: error instanceof ServiceError ? error.code : 'BROKE', request });
    }
    working = null;
    tell();
  }

  const ask = (request) => work(request, async (signal) => {
    const answer = await talk.ask({ request, draft: now(), env: env(), news, signal, pause,
      onDoing: ({ key, params }) => doing(key, params),
      isTooMuch: (spent) => isTooMuch(choices.get(), spent) });
    const dollars = dollarsOf(choices.get().model, answer.spent, answer.spent.largest);
    spentInAll += dollars ?? 0;
    answered({ ...answer, spent: { dollars, tokens: answer.spent.input + answer.spent.output } });
  });

  const prepare = (request) => work(request, async () => {
    const start = now(), summary = missionSummary({ state: start.state, ...env() }, { isFresh: start.isFresh && !isChanged(start) });
    add({ kind: 'paste', text: textToPaste(request, summary, env(), { news }) });
  });

  /** @returns {string} why the text cannot be read, or '' */
  function paste(text) {
    const reply = attempt(() => readReply(text));
    if (reply.error) return refusalText(reply.error);
    try {
      const answer = runReply(reply, { draft: now(), env: env() });
      thread = thread.filter((entry) => entry.kind !== 'paste');
      answered(answer, answer);
      news = '';
    } catch (error) {
      console.error(error);
      return t('assistant.error.BROKE');
    }
    tell();
    return '';
  }

  function apply() {
    if (!draft) return;
    const { state, base } = draft, before = app.store?.state ?? null;
    isApplying = true;
    mark('applied');
    news = NEWS.applied;
    propose(null);
    if (!app.store) app.openMission(createStore(base, { terrain: app.terrain, tables: loadTables() }));
    app.store.replace(state, 'op.assistant');
    isApplying = false;
    onApplied(before);
    tell();
  }

  function drop(status = 'dropped', why = '') {
    if (!draft) return;
    mark(status, why);
    news = status === 'dropped' ? NEWS.dropped : NEWS.changed;
    propose(null);
    tell();
  }

  // the mission changes under a proposal: it is made again on what the mission has become, or it no longer holds
  app.onChange((what) => {
    // with no mission open, another map may be taken: what was drawn on this one is nowhere on it
    if (what === 'terrain' && !app.store) {
      if (!app.terrain) working?.stop();
      if (draft && app.terrain?.theatre !== draft.base.theatre) drop();
      return;
    }
    if (isApplying || !['mission', 'state'].includes(what)) return;
    if (what === 'mission') {
      working?.stop();
      drop();
      news = '';
      return;
    }
    if (!draft) return void (news = thread.length ? NEWS.changed : '');
    if (app.store.state === draft.base) return;
    const again = onMission(draft, app.store.state, env());
    if (!again.ok) return drop('lost', refusalText(again.error));
    propose(again.draft);
    thread = thread.map((entry) => (entry.status === 'waiting' ? { ...entry, proposal: proposalOf(again.draft, env(), []) } : entry));
    tell();
  });

  /** The same request once more: what failed is no longer shown. */
  function retry(entry) {
    const at = thread.indexOf(entry);
    thread = thread.filter((_, i) => i !== at && !(i === at - 1 && thread[i].kind === 'ask'));
    return ask(entry.request);
  }

  return {
    get thread() { return thread; },
    get working() { return working; },
    get isWaiting() { return draft !== null; },
    get spentInAll() { return spentInAll; },
    ask,
    retry,
    prepare,
    paste,
    apply,
    drop: () => drop(),
    stop: () => working?.stop(),
    /** Takes the map to the proposal again: it has more room, or less. */
    showAgain: () => draft && show(draft),
    /** The words go away; what waits is dropped with them, for nothing would say any more what it is. */
    forget() {
      if (working) return;
      drop();
      thread = [];
      news = '';
      talk.forget();
      tell();
    },
    onChange: (fn) => listeners.push(fn),
  };
}

const WAITING = 'assistant.waiting';
