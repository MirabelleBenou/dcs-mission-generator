/**
 * How DCS draws a static that our tables do not know. The mission it was found in says it in the fields of DCS, and they are kept as they
 * are: with them, the same static can be put elsewhere; without them, DCS would not load the mission.
 *
 * @typedef {{ category: string, shape_name?: string, rate?: number, livery_id?: string, mass?: number, canCargo?: boolean,
 *   effectPreset?: number, effectTransparency?: number }} Look
 */
import { get } from './lua.js';
import { problemWith } from './schema.js';

const WORD = { type: 'string', minLength: 1 },
  NUMBER = { type: 'number' };

export const LOOK = {
  type: 'object',
  properties: {
    category: WORD,
    shape_name: WORD,
    rate: NUMBER,
    livery_id: WORD,
    mass: NUMBER,
    canCargo: { type: 'boolean' },
    effectPreset: NUMBER,
    effectTransparency: NUMBER,
  },
  required: ['category'],
  additionalProperties: false,
};

/** The look of a static of the mission, or null for what is not one. @param {object} unit  its table @returns {Look | null} */
export function lookOf(unit) {
  const said = Object.entries(LOOK.properties).flatMap(([field, schema]) => {
    const value = get(unit, field);
    return problemWith(schema, value) ? [] : [[field, value]];
  });
  return get(unit, 'category') === undefined ? null : Object.freeze(Object.fromEntries(said));
}
