/**
 * Where the page is served from, and what the address asks. A Ready Room serves the page under its own address and may open it for a
 * planned session: `?event=<uuid>&occ=<day>`. Anywhere else (a file, the public site) nothing here is ever asked.
 */
import { EVENT } from '../core/meta.js';
import { problemWith } from '../core/schema.js';

const HERE = '/outils/mission-generator';
const MISSION_PLAN = '/outils/mission-plan/';
const OURS = ['event', 'occ'];

/** @param {{ protocol: string, pathname: string }} location */
export const isInReadyRoom = ({ protocol, pathname }) => ['http:', 'https:'].includes(protocol)
  && (pathname === HERE || pathname.startsWith(`${HERE}/`));

/**
 * @typedef {{ event_id: string, occ_date: string }} Session  a planned session, by the names of the contract. `occ_date` is a day in the
 *   time zone of the Ready Room: it is copied, never worked out
 */

const isSession = session => Object.entries(session).every(([name, value]) => !problemWith(EVENT.properties[name], value));

/**
 * What the address asks, and the address without it: reloading the page must not prepare a second time.
 * @param {{ pathname: string, search: string, hash: string }} location
 * @returns {{ asked: Session | null, isWrong: boolean, rest: string } | null}  null when it asks nothing; `isWrong`: it asks for a session
 *   that cannot be; `asked` null without `isWrong`: a shared work goes first
 */
export function readAddress({ pathname, search, hash }) {
  const params = new URLSearchParams(search);
  if (!OURS.some(name => params.has(name))) return null;
  // what is left keeps its own writing
  const left = search.replace(/^\?/, '').split('&').filter(part => part && !OURS.includes(nameOf(part)));
  const rest = pathname + (left.length ? `?${left.join('&')}` : '') + hash;
  if (params.has('partage')) return { asked: null, isWrong: false, rest };
  const session = { event_id: params.get('event') ?? '', occ_date: params.get('occ') ?? '' };
  return isSession(session) ? { asked: session, isWrong: false, rest } : { asked: null, isWrong: true, rest };
}

const nameOf = part => new URLSearchParams(part).keys().next().value;

/** A work that was handed in, opened in Mission Plan. @param {string} id  of the deposit */
export const inMissionPlan = id => `${MISSION_PLAN}?partage=${encodeURIComponent(id)}`;

/** The same session? @param {Session | null | undefined} a @param {Session | null | undefined} b */
export const isSame = (a, b) => Boolean(a && b) && a.event_id.toLowerCase() === b.event_id.toLowerCase() && a.occ_date === b.occ_date;
