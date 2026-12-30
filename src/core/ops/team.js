/** The hour of the flights that work together. */
import { moveTeamHour } from '../team-hours.js';
import { ID, REFUSALS, defineOp, fields } from './define.js';

export const setTeamHour = defineOp({
  name: 'set_team_hour',
  summary: 'Moves H, so that a flight that is late is on time: all the others of its team leave later by as much.',
  input: fields({ groupId: ID }),
  refuses: [REFUSALS.notFound],
  returns: { byS: 'by how much H moved, in seconds' },
  run: (ctx, { groupId }) => ({ warnings: [], ...moveTeamHour(ctx, groupId) }),
});
