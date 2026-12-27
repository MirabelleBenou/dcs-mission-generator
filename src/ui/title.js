/** What a mission is called on the screen and in the name of its files. */
import { briefing } from '../core/views.js';

/** The title that the briefing gives, or the name of the file it comes from; '' for a mission without a name. @param {import('./app.js').App} app */
export const titleOf = ({ store, work }) => briefing(store.state).title.trim() || work.fileName;
