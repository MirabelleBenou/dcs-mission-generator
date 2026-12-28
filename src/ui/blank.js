/** An empty mission. For a session planned in a Ready Room, it has its name and its map from the start, and remembers what it is for. */
import { blankMission } from '../core/blank.js';
import { createStore } from '../core/store.js';
import { loadTables } from '../core/tables.js';

/**
 * @param {import('./app.js').App} app
 * @param {Object} [wanted]  as in `blankMission`. The day of the session is never that of the mission
 * @returns {import('../core/state.js').State}  it refuses a map that we cannot make a mission on: UNKNOWN_THEATRE
 */
export function emptyMission({ prepared }, wanted = {}) {
  const tables = loadTables();
  if (!prepared) return blankMission(tables, wanted);
  const store = createStore(blankMission(tables, { ...wanted, ...(prepared.theatre && { theatre: prepared.theatre }) }), { tables });
  store.run('set_event', { event: prepared.event });
  store.run('set_briefing', { title: prepared.title });
  return store.state;
}
