/**
 * The Ready Room of a squadron, when the page is served by one: what it says of an event (`dcs-mission-context-v1`), and what it takes
 * back. No DOM here. Outside a Ready Room nothing is ever asked, and nothing is said. It is told apart as Mission Plan does: the page is
 * under its own path there, and /api/me answers.
 */
const CONTEXT_FORMAT = 'dcs-mission-context-v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d\d-\d\d$/;
const HOME = '/outils/mission-generator';
const TIMEOUT_MS = 120000;
/** DCS has four aircraft in a group at most; the order shows six flights of players. */
const FLIGHT_SIZE = 4;
const MOST_FLIGHTS = 6;
const SESSION = { least: 45, most: 360 };
const HOUR_MS = 3600000, DAY_MS = 24 * HOUR_MS;

export const inReadyRoom = ({ protocol, pathname }) => (protocol === 'http:' || protocol === 'https:')
  && (pathname === HOME || pathname.startsWith(`${HOME}/`));

/**
 * `?event=…&occ=…`, read then taken out of the address, so that a reload does not prepare a second time.
 * @returns {{ event: string, occ: string } | null}
 */
export function takeAddress(location, history) {
  const query = new URLSearchParams(location.search), event = query.get('event'), occ = query.get('occ');
  if (event === null && occ === null) return null;
  query.delete('event');
  query.delete('occ');
  const rest = query.toString();
  try {
    history.replaceState(history.state, '', `${location.pathname}${rest && `?${rest}`}${location.hash}`);
  } catch { /* the address stays: it is read once in a load */ }
  return event !== null && occ !== null ? { event, occ } : null;
}

export const isOccurrence = ({ event, occ }) => UUID.test(event) && DATE.test(occ);

/** One line, without what a briefing cannot hold. */
export const oneLine = text => (typeof text === 'string'
  ? text.replace(/\p{Cs}/gu, '').replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim() : '');

const occurrenceUrl = ({ event_id: event, occ_date: date }) =>
  `/api/events/${encodeURIComponent(event)}/occurrences/${encodeURIComponent(date)}`;

const WHY = { 401: 'auth', 403: 'denied', 404: 'gone', 409: 'full', 413: 'size', 422: 'refused' };
/** Why a request did not do: `status` is told when the answer says no more than that. */
const failed = response => {
  const error = WHY[response?.status] ?? 'net';
  return { error, ...(error === 'net' && response && { status: response.status }) };
};
const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);
const isDone = response => response?.status === 200 || response?.status === 201;

/**
 * @param {{ location: Location, history: History, fetch: typeof fetch }} browser
 */
export function createReadyRoom({ location, history, fetch }) {
  const arrival = takeAddress(location, history);
  const ask = async (address, init) => {
    try {
      return await fetch(address, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
    } catch {
      return null;
    }
  };
  const me = inReadyRoom(location) ? ask('/api/me').then(response => response?.status ?? 0) : Promise.resolve(0);
  const isOn = async () => (await me) === 200;
  const read = async (address, isGood) => {
    const response = await ask(address);
    if (response?.status !== 200) return failed(response);
    try {
      const value = await response.json();
      return isGood(value) ? { value } : { error: 'read' };
    } catch {
      return { error: 'read' };
    }
  };

  /** @param {{ event_id: string, occ_date: string }} mission */
  async function context(mission) {
    const { value, ...why } = await read(`${occurrenceUrl(mission)}/contexte`, it => isObject(it) && it.format === CONTEXT_FORMAT
      && oneLine(it.titre) !== '' && Number.isFinite(Date.parse(it.debut)));
    if (!value) return why;
    return { context: { ...value, titre: oneLine(value.titre),
      inscrits: (Array.isArray(value.inscrits) ? value.inscrits : []).filter(isObject) } };
  }

  async function deposits(mission) {
    const { value, ...why } = await read(`${occurrenceUrl(mission)}/depots`, it => Array.isArray(it?.depots));
    return value ? { deposits: value.depots.filter(isObject) } : why;
  }

  /**
   * The missions to come where I am present, from twelve hours ago to a week ahead.
   * @param {number} now
   */
  async function upcoming(now) {
    const day = ms => new Date(ms).toISOString().slice(0, 10);
    const { value, ...why } = await read(`/api/events?from=${day(now - DAY_MS)}&to=${day(now + 8 * DAY_MS)}`, Array.isArray);
    if (!value) return why;
    const missions = value.filter(isObject).filter(one => one.my_state === 'present' && typeof one.occ_date === 'string'
      && ['string', 'number'].includes(typeof one.event_id))
      .map(one => ({ event_id: String(one.event_id), occ_date: one.occ_date, titre: oneLine(one.title), debut: one.start_at_utc }))
      .filter(({ debut }) => Date.parse(debut) >= now - 12 * HOUR_MS && Date.parse(debut) <= now + 7 * DAY_MS);
    return { missions: missions.sort((a, b) => Date.parse(a.debut) - Date.parse(b.debut)) };
  }

  /**
   * Gives a file to a mission. `replaces` is the id of the deposit of the same package: it is written over, and given anew if it has
   * gone since.
   * @param {{ event_id: string, occ_date: string }} mission
   * @param {{ kind: string, name: string, body: BodyInit, type: string, replaces?: string }} file
   * @returns {Promise<{ ok?: true, error?: string, status?: number }>}
   */
  async function deposit(mission, { kind, name, body, type, replaces }) {
    const nom = `nom=${encodeURIComponent(name)}`, send = (method, address) => ask(address, { method, body,
      headers: { 'Content-Type': type } });
    let response = replaces === undefined ? null : await send('PUT', `/api/depots/${encodeURIComponent(replaces)}?${nom}`);
    if (replaces === undefined || response?.status === 404) {
      response = await send('POST', `${occurrenceUrl(mission)}/depots?kind=${kind}&${nom}`);
    }
    return isDone(response) ? { ok: true } : failed(response);
  }

  return { arrival, me, isOn, context, deposits, upcoming, deposit };
}

/** The visit aimed at: what the order takes of the length of the event, or nothing. */
export const sessionOf = ({ duree_min: minutes }) => (Number.isFinite(minutes) && minutes > 0
  ? Math.min(SESSION.most, Math.max(SESSION.least, Math.round(minutes))) : null);

/**
 * The seats that those present ask for: flights of players, one type each, four seats at most; who has ticked no type that we know goes
 * in a flight left to the draw. A pilot counts once, under the first type that we know. The « maybe » are only counted.
 *
 * @param {Object[]} inscrits  as the context gives them
 * @param {(type: string) => boolean} isFlown  can players fly it?
 */
export function seatsOf(inscrits, isFlown) {
  const present = inscrits.filter(one => one.etat === 'present'), byType = new Map(), unknown = new Set();
  for (const { types } of present) {
    const ticked = (Array.isArray(types) ? types : []).filter(type => typeof type === 'string');
    const type = ticked.find(isFlown) ?? null;
    if (type === null) ticked.forEach(one => unknown.add(oneLine(one)));
    byType.set(type, (byType.get(type) ?? 0) + 1);
  }
  // those left to the draw come last
  const sorts = [...byType].sort(([a], [b]) => (a === null) - (b === null));
  const all = sorts.flatMap(([type, seats]) => Array.from({ length: Math.ceil(seats / FLIGHT_SIZE) },
    (_, i) => ({ type, count: Math.min(FLIGHT_SIZE, seats - i * FLIGHT_SIZE), airfieldId: null })));
  const flights = all.slice(0, MOST_FLIGHTS);
  return { present: present.length, maybe: inscrits.filter(one => one.etat === 'maybe').length, unknown: [...unknown].filter(Boolean),
    sorts: sorts.map(([type, seats]) => ({ type, seats })), flights,
    left: all.slice(MOST_FLIGHTS).reduce((sum, { count }) => sum + count, 0) };
}
