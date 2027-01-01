/**
 * What goes on between the user and the assistant: the requests, the answers, the proposal that waits, and the one thing that touches the
 * mission, « Apply ». No DOM: the panel draws what is here, the map shows `app.draft`.
 *
 * @typedef {Object} Entry   one thing of the thread
 * @property {'ask' | 'answer' | 'error' | 'paste'} kind
 * @property {string} [text]      what was asked, or the text to paste
 * @property {string} [say]       the words of the model
 * @property {import('./changes.js').Proposal | null} [proposal]  null when nothing changed
 * @property {'waiting' | 'old' | 'applied' | 'undone' | 'dropped' | 'lost'} [status]  of the proposal
 * @property {number} [nth]       of what was applied: as long as its mission is there, it may be undone, and then taken again
 * @property {string} [why]       why it no longer holds
 * @property {string | null} [short]
 * @property {{ dollars: number | null, tokens: number } | null} [spent]  of an answer, or of an error that came after turns were paid
 * @property {string} [code]      of an error
 * @property {object} [params]    what its sentence needs
 * @property {string} [request]   what to ask again
 * @property {import('./draft.js').Draft} [from]  what a text to paste was prepared on
 * @property {() => Object} [reword]  what the card says, written again in the language of the page: the parts that change
 *
 * @typedef {{ draft: import('./draft.js').Draft, about: object, before: object, after: object }} Applied  a proposal that was applied,
 *   what its card said besides what changes, and the mission before and after
 */
import { createStore } from '../../core/store.js';
import { loadTables } from '../../core/tables.js';
import { freshOrder, newSeed } from '../panels/asked.js';
import { withUsual } from '../panels/usual.js';
import { refusalText } from '../refusals.js';
import { createSession } from '../session.js';
import { embeddedTexts, language, t } from '../i18n.js';
import { ServiceError, claudeService } from './claude.js';
import { becomes, lostText, proposalOf } from './changes.js';
import { attempt, draftOn, isChanged, onMission } from './draft.js';
import { holdsKey } from './key.js';
import { NEWS, textToPaste } from './prompt.js';
import { createPurse } from './purse.js';
import { readReply, runReply } from './reply.js';
import { missionSummary } from './summary.js';
import { createTalk, openingLetters } from './talk.js';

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
  let draft = null, news = '', spentInAll = 0, unpriced = 0, isApplying = false;
  /** What the card of that proposal says besides what changes, and the request that it answers. */
  let about = { refused: [], seen: undefined, request: '' };
  /** What became of each proposal: 'applied', 'dropped', or the one that took its place. A text may come back long afterwards. */
  const fates = new WeakMap();
  /** @type {Map<number, Applied>} what was applied to the open mission, by the number that its entry has */
  const applied = new Map();
  let nth = 0;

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
  /** `lost`: says why the proposal no longer holds, when that is what becomes of it. */
  const mark = (status, lost) => {
    thread = thread.map((entry) => (entry.status === 'waiting'
      ? { ...entry, status, ...(lost && withReason(entry.reword, lost)) } : entry));
  };
  const withReason = (reword, lost) => {
    const both = () => ({ ...reword?.(), why: lost() });
    return { why: lost(), reword: both };
  };

  /** The proposal is what the map shows, and nothing but that: the mission is still that of the store. */
  function propose(next) {
    if (next && draft) fates.set(draft, next);
    draft = next;
    if (!next) return app.setDraft(null);
    const store = createStore(next.state, { terrain: app.terrain, tables: loadTables() });
    return app.setDraft({ base: next.base, store, session: createSession({ store }), becomes: (key) => becomes(next, key) });
  }

  function answered({ draft: made, say, refused, short, spent }, { back = '', request = '' } = {}) {
    // the user may have changed the mission in the meantime
    const held = app.store && made.base !== app.store.state ? onMission(made, app.store.state, env()) : { ok: true, draft: made };
    if (!held.ok) {
      const state = app.store.state, lost = () => lostText(made, state, held);
      drop('lost', lost);
      return add({ kind: 'answer', say, short, spent, proposal: null, status: 'lost', request, ...withReason(undefined, lost) });
    }
    const next = held.draft, seen = now();
    const isProposal = isChanged(next) && next !== draft;
    if (next !== draft) {
      mark('old');
      propose(isChanged(next) ? next : null);
    }
    const card = isProposal || refused.length ? worded(next, refused, seen) : {};
    if (isProposal) about = { refused, seen, request };
    add({ kind: 'answer', say, short, spent, request, ...card, ...(isProposal && { status: 'waiting' }) });
    if (back) add({ kind: 'paste', text: back, isBack: true, from: next, request });
    if (isProposal) queueMicrotask(() => draft === next && show(next));         // once the panel and the band have their size
    return undefined;
  }

  /** What a card says of a proposal, and how to say it again in another language. */
  function worded(made, refused, seen) {
    const reword = () => ({ proposal: proposalOf(made, env(), refused, seen) });
    return { ...reword(), reword };
  }

  /** The map that a card was drawn on may have been left since: its lines then stay as they were. */
  const rewrite = (onProposal = () => {}) => {
    thread = thread.map((entry) => {
      try {
        const again = entry.reword?.();
        if (again?.proposal) onProposal(entry.proposal, again.proposal);
        return again ? { ...entry, ...again } : entry;
      } catch (error) {
        console.error(error);
        return entry;
      }
    });
    tell();
  };

  /** Whoever asks, and whatever breaks: the mission is not touched, and what waited still waits. */
  async function work(request, run) {
    if (working) return;
    if (holdsKey(request)) {
      add({ kind: 'error', code: 'KEY_IN_REQUEST', request: '' });
      return tell();
    }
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
      const { code = 'BROKE', params } = error instanceof ServiceError ? error : {};
      add({ kind: 'error', code, params, request, spent: error.spent });
    }
    working = null;
    return tell();
  }

  const ask = (request) => work(request, async (signal) => {
    const { model, limit } = choices.get(), purse = createPurse({ model, limit });
    try {
      const answer = await talk.ask({ request, draft: now(), env: env(), news, signal, pause, purse, model,
        onDoing: ({ key, params }) => doing(key, params) });
      // the last word may come back as he is told to stop
      if (signal.aborted) throw new ServiceError('STOPPED');
      answered({ ...answer, spent: purse.spent }, { request });
    } catch (error) {
      throw purse.spent.tokens ? Object.assign(error, { spent: purse.spent }) : error;
    } finally {
      const { dollars, tokens } = purse.spent;
      spentInAll += dollars ?? 0;
      unpriced += dollars === null ? tokens : 0;
    }
  });

  const prepare = (request) => work(request, async () => {
    const from = now(), summary = missionSummary({ state: from.state, ...env() }, { isFresh: from.isFresh && !isChanged(from) });
    add({ kind: 'paste', text: textToPaste(request, summary, env(), { news }), from, request });
  });

  /**
   * What an answer that comes back is about: the draft that its text was prepared on, for the numbers in it are those of then. Once that
   * was applied, it is the mission that came out of it. Null when it was dropped since: nobody knows what the numbers are.
   */
  function stillOf(from) {
    if (!isChanged(from)) return from;
    let last = from;
    while (typeof fates.get(last) === 'object') last = fates.get(last);
    return fates.get(last) === 'applied' ? draftOn(from.state) : last === draft ? from : null;
  }

  /** @returns {string} why the text cannot be read, or '' */
  function paste(text) {
    const { from, request } = thread.findLast((entry) => entry.kind === 'paste'), reply = attempt(() => readReply(text));
    if (reply.error) return refusalText(reply.error);
    const start = stillOf(from);
    if (!start) return t('assistant.paste.gone');
    try {
      const answer = runReply(reply, { draft: start, env: env() });
      thread = thread.filter((entry) => entry.kind !== 'paste');
      answered(answer, { back: answer.back, request });
      news = '';
    } catch (error) {
      console.error(error);
      return t('assistant.error.BROKE');
    }
    tell();
    return '';
  }

  /** While he works on what comes next, the proposal that he works from stays as it is: neither applied twice, nor back once dropped. */
  function apply() {
    if (!draft || working) return;
    const { state, base } = draft, before = app.store?.state ?? null;
    isApplying = true;
    const made = { draft, about, before: null, after: state };
    fates.set(draft, 'applied');
    applied.set(nth += 1, made);
    thread = thread.map((entry) => (entry.status === 'waiting' ? { ...entry, status: 'applied', nth } : entry));
    news = NEWS.applied;
    propose(null);
    if (!app.store) app.openMission(createStore(base, { terrain: app.terrain, tables: loadTables() }));
    made.before = app.store.state;
    app.store.replace(state, 'op.assistant');
    isApplying = false;
    onApplied(before);
    tell();
  }

  /**
   * An undo that goes back to the mission of before takes what was applied away with it; a redo brings it back, whatever became of it
   * meanwhile: taken again, it has nothing to wait for any more.
   */
  function followUndo() {
    const { state } = app.store;
    const isHere = ({ status, nth: n }) => {
      const { before, after } = applied.get(n) ?? {};
      return applied.has(n) && state === (status === 'applied' ? before : after);
    };
    if (thread.some((entry) => entry.status === 'waiting' && isHere(entry))) propose(null);
    if (!thread.some(isHere)) return;
    thread = thread.map((entry) => {
      if (!isHere(entry)) return entry;
      const status = entry.status === 'applied' ? 'undone' : 'applied';
      fates.set(applied.get(entry.nth).draft, status === 'applied' ? 'applied' : 'dropped');
      return { ...entry, status, why: undefined };
    });
    tell();
  }

  /** What was applied and then undone waits again, on what the mission is now. */
  function takeAgain({ nth: n }) {
    const made = applied.get(n);
    if (!made || working || draft) return;
    const held = onMission(made.draft, app.store.state, env());
    const renew = (entry) => { thread = thread.map((one) => (one.nth === n ? { ...one, ...entry } : one)); };
    if (held.ok) {
      about = made.about;
      const { refused, seen } = about;
      if (held.draft !== made.draft) fates.set(made.draft, held.draft);
      else fates.delete(made.draft);
      propose(held.draft);
      renew({ status: 'waiting', ...worded(held.draft, refused, seen) });
      queueMicrotask(() => draft === held.draft && show(draft));
    } else {
      const state = app.store.state;
      renew({ status: 'lost', ...withReason(undefined, () => lostText(made.draft, state, held)) });
    }
    tell();
  }

  function drop(status = 'dropped', lost) {
    if (!draft) return;
    fates.set(draft, 'dropped');
    mark(status, lost);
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
      applied.clear();
      news = '';
      return;
    }
    followUndo();
    if (!draft) return void (news = thread.length ? NEWS.changed : '');
    if (app.store.state === draft.base) return;
    const again = onMission(draft, app.store.state, env()), held = draft, { state } = app.store;
    if (!again.ok) return drop('lost', () => lostText(held, state, again));
    propose(again.draft);
    const card = worded(again.draft, about.refused, about.seen);
    thread = thread.map((entry) => (entry.status === 'waiting' ? { ...entry, ...card } : entry));
    tell();
  });

  /** The same request once more: what failed is no longer shown. */
  function retry(entry) {
    const at = thread.indexOf(entry);
    thread = thread.filter((_, i) => i !== at && !(i === at - 1 && thread[i].kind === 'ask'));
    return ask(entry.request);
  }

  return {
    /** What a request would send now; undefined as long as the ground is not there to say it. */
    get letters() {
      if (!app.terrain) return undefined;
      return openingLetters(now(), env());
    },
    get thread() { return thread; },
    get working() { return working; },
    get isWaiting() { return draft !== null; },
    /** What the requests of this page cost at most, whatever came of them; `tokens`: those of a model without a known price. */
    get spentInAll() { return { dollars: spentInAll, tokens: unpriced }; },
    ask,
    retry,
    prepare,
    paste,
    apply,
    drop: () => !working && drop(),
    takeAgain,
    /** Is what was undone still there to be taken? Not once its mission is closed. */
    canTake: (entry) => entry.status === 'undone' && applied.has(entry.nth),
    /** The same thing asked once more, on what the mission has become. */
    again: ({ request }) => (choices.get().way === 'paste' ? prepare(request) : ask(request)),
    stop: () => working?.stop(),
    rewrite,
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
