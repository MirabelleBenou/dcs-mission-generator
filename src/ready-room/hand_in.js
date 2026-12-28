/** Handing files in: what each one would take the place of, then one after the other. */

/** After one of these, the others would be told the same. */
const FOR_ALL = ['signedOut', 'forbidden', 'gone', 'offline'];
const ONE_FOR_EACH_PILOT = ['travail', 'mission'];

/**
 * @typedef {{ id: string, name: string, at: string }} Deposit
 * @typedef {Object} Piece
 * @property {string} id
 * @property {'travail'|'paquet'|'calque'|'mission'} kind   as the Ready Room calls them
 * @property {string} name        what the others will read in the list
 * @property {string|Uint8Array} content
 */

/** The deposits of the user, out of the answer of the Ready Room. @param {any} value */
export const readMine = value => (Array.isArray(value?.depots) ? value.depots : []).filter(one => one?.mien === true)
  .map(({ id, kind, nom, le }) => ({ id: String(id), kind, name: String(nom ?? ''), at: String(le ?? '') }));

/**
 * What a piece would take the place of, or null. A pilot has one work for each mission, that a second one replaces without a word; of the
 * packages and the layers there may be several, and one of the same name is ours, given before.
 * @param {{ kind: string, name: string }} piece
 * @param {(Deposit & { kind: string })[]} mine
 * @param {Deposit | null} [myWork]   what the context says of the work, when the list does not have it
 * @returns {Deposit | null}
 */
export function replacedBy({ kind, name }, mine, myWork = null) {
  const same = mine.filter(one => one.kind === kind);
  if (ONE_FOR_EACH_PILOT.includes(kind)) return same[0] ?? (kind === 'travail' ? myWork : null);
  return same.find(one => one.name === name) ?? null;
}

/**
 * Hands the pieces in, one at a time; what one is refused does not stop the others, unless it would be the same for all.
 * @param {import('./client.js').Client} client
 * @param {import('./address.js').Session} session
 * @param {(Piece & { replaces: Deposit | null })[]} pieces
 * @param {(piece: Piece, result: { ok: boolean, why?: string, id?: string }) => void} tell
 */
export async function handIn(client, session, pieces, tell) {
  for (const piece of pieces) {
    const answer = await giveOne(client, session, piece);
    tell(piece, answer.ok ? { ok: true, id: String(answer.value?.id ?? '') } : answer);
    if (!answer.ok && FOR_ALL.includes(answer.why)) return;
  }
}

async function giveOne(client, session, piece) {
  const { kind, replaces } = piece;
  if (replaces && !ONE_FOR_EACH_PILOT.includes(kind)) {
    const answer = await client.replace(replaces.id, piece);
    // it was taken away in the meantime: then it is a new one
    if (answer.ok || answer.why !== 'gone') return answer;
  }
  return client.add(session, piece);
}
