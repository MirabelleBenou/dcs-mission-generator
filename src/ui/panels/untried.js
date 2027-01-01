/** What is not known of a transport: nobody has landed there yet. */
import { linesOf } from '../../core/power-lines.js';
import { t } from '../i18n.js';
import { note } from '../kit.js';

/** @param {object | null} terrain */
export const untriedNote = terrain => note(t(linesOf(terrain) ? 'genre.transport.untried.lines' : 'genre.transport.untried'));
