/**
 * What DCS has no place for: how a group came here, the targets that are already on the map, the objective, the order given to the
 * generator, what is drawn on the map of the page, what of it was written on the F10 map (`f10`), and what the players were told of the
 * enemy when somebody wrote a line of the briefing (`briefingLevels`), the event that the mission was prepared for (`event`), and what was
 * asked of the life of its bases (`life`).
 * Saved in the .miz as mission_generator.json, so it is read back with the same care as any file from outside.
 */
import { problemWith } from './schema.js';

export const META_FILE = 'mission_generator.json';
const FORMAT = 'dcs-mission-generator-v1';

/** The part of `meta.groups[id]` that whoever adds a group may give. */
export const GROUP_META = {
  type: 'object',
  properties: {
    source: { enum: ['generated', 'placed', 'life'] }, // `life`: for the eye alone (src/core/life.js); no draw counts it
    role: { type: 'string' },
    template: { type: ['string', 'null'] },
    level: { type: ['string', 'null'] },
    threatPoints: { type: 'number', minimum: 0 },
    formation: { type: ['string', 'null'] },
    spacingM: { type: ['number', 'null'], minimum: 0 },
    locked: { type: 'boolean' },
    slot: { type: 'string' }, // which of the groups of the draw it is
    site: { type: 'string' }, // the name of its site: the generator keeps a site as a whole, or takes it away as a whole
    set: { type: 'integer', minimum: 1 }, // the first group of its template
    rescueOf: { type: 'integer', minimum: 1 }, // the unit of the ship that this helicopter guards: its route is that of the ship
    why: {
      type: 'array',
      items: {
        type: 'object',
        properties: { code: { type: 'string' }, params: { type: 'object' } },
        required: ['code'],
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
};

export const TARGET_KINDS = ['bridge', 'building', 'runway', 'free'];

const NUMBER_OR_NULL = { type: ['number', 'null'] };
const TARGET = {
  type: 'object',
  properties: {
    id: { type: 'integer', minimum: 1 },
    kind: { enum: TARGET_KINDS },
    x: { type: 'number' },
    y: { type: 'number' },
    headingDeg: NUMBER_OR_NULL,
    lengthM: NUMBER_OR_NULL,
    widthM: NUMBER_OR_NULL,
    airfieldId: { type: ['integer', 'null'] },
    zoneId: { type: ['integer', 'null'] },
    source: { enum: ['generated', 'placed'] },
  },
  required: ['id', 'kind', 'x', 'y'],
  additionalProperties: false,
};

/**
 * The layers of Mission Plan. What is in an item is for the page to check when it draws it. `to`, one of VIEWERS_OF_LAYER, says who a layer
 * is for in all that is given; one that has none is for nobody.
 */
export const DRAWINGS = {
  type: 'array',
  items: {
    type: 'object',
    properties: { id: { type: 'string', minLength: 1 }, name: { type: 'string' }, items: { type: 'array', items: { type: 'object' } } },
    required: ['id', 'items'],
  },
};

/** The event of a Ready Room that the mission was prepared for. */
export const EVENT = {
  type: 'object',
  properties: {
    event_id: { type: 'string', minLength: 1 },
    occ_date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    titre: { type: 'string', minLength: 1 },
    debut: { type: 'string', minLength: 1 },
  },
  required: ['event_id', 'occ_date', 'titre', 'debut'],
  additionalProperties: false,
};

/** The event of a meta, or null. It may come from a file: what does not hold is none, and the rest of the meta stays. */
export const eventOf = ({ event }) => (event && !problemWith(EVENT, event) && Number.isFinite(Date.parse(event.debut)) ? event : null);

export const VIEWERS_OF_LAYER = ['blue', 'red', 'all', 'nobody'];

const META = {
  type: 'object',
  properties: {
    format: { enum: [FORMAT] },
    groups: {
      type: 'object',
      additionalProperties: { ...GROUP_META, properties: { ...GROUP_META.properties, touched: { type: 'boolean' } } },
    },
    targets: { type: 'array', items: TARGET },
    objective: {
      type: ['object', 'null'],
      properties: { group: { type: 'integer' }, target: { type: 'integer' } },
      additionalProperties: false,
    },
    generator: { type: ['object', 'null'] },
    briefing: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        properties: { text: { type: 'string' }, from: { type: 'string' } },
        required: ['text', 'from'],
        additionalProperties: false,
      },
    },
    drawings: DRAWINGS,
    briefingLevels: { type: 'object' },
    f10: { type: 'array', items: { type: 'object' } },
    life: { type: ['object', 'null'] }, // read by `lifeOf` of life.js, which gives none for one that does not hold
  },
  required: ['format', 'groups', 'targets'],
};

const EMPTY = Object.freeze({
  format: FORMAT,
  groups: Object.freeze({}),
  targets: Object.freeze([]),
  objective: null,
  generator: null,
  briefing: Object.freeze({}),
  drawings: Object.freeze([]),
});

/** The meta of a mission that nobody has touched here. Always the same object. */
export function emptyMeta() {
  return EMPTY;
}

/**
 * The meta written in a mission, without what no longer exists: the DCS editor may have been there since. A meta that is not ours is empty.
 * @param {string} text
 * @param {{ groupIds: Set<number>, zoneIds: Set<number> }} existing
 */
export function readMeta(text, { groupIds, zoneIds }) {
  const value = parse(text);
  if (value === null || problemWith(META, value)) return EMPTY;
  const groups = Object.fromEntries(Object.entries(value.groups).filter(([id]) => groupIds.has(Number(id))));
  const targets = value.targets.map((t) => ({ ...t, zoneId: zoneIds.has(t.zoneId) ? t.zoneId : null }));
  // a part that a later version of this program wrote is kept: it is not ours to lose
  const { objective = null, generator = null, briefing = {}, drawings = [], ...others } = value;
  const stands = objective && (groupIds.has(objective.group) || targets.some((t) => t.id === objective.target));
  return { ...others, format: FORMAT, groups, targets, objective: stands ? objective : null, generator, briefing, drawings };
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
