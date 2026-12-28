/**
 * What DCS has no place for: how a group came here, the targets that are already on the map, the objective, the order given to the
 * generator, what is drawn on the map of the page.
 * Saved in the .miz as mission_generator.json, so it is read back with the same care as any file from outside.
 */
import { problemWith } from './schema.js';

export const META_FILE = 'mission_generator.json';
const FORMAT = 'dcs-mission-generator-v1';

/** The part of `meta.groups[id]` that whoever adds a group may give. */
export const GROUP_META = {
  type: 'object',
  properties: {
    source: { enum: ['generated', 'placed'] },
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

/** The layers of Mission Plan. What is in an item is for the page to check when it draws it. */
export const DRAWINGS = {
  type: 'array',
  items: {
    type: 'object',
    properties: { id: { type: 'string', minLength: 1 }, name: { type: 'string' }, items: { type: 'array', items: { type: 'object' } } },
    required: ['id', 'items'],
  },
};

/**
 * The session planned in a Ready Room that the mission is for, in the words of its contract. Who signed up for it is never here: the page
 * reads that again each time.
 */
export const EVENT = {
  type: 'object',
  properties: {
    event_id: { type: 'string', pattern: '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' },
    occ_date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
    titre: { type: 'string', pattern: '^[^]{1,120}$' },
    debut: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(:\\d{2}(\\.\\d+)?)?(Z|[+-]\\d{2}:\\d{2})$' },
  },
  required: ['event_id', 'occ_date', 'titre', 'debut'],
  additionalProperties: false,
};

/** Is it a session that can be written down, at an hour that exists? */
export const isEvent = (value) => !problemWith(EVENT, value) && !Number.isNaN(Date.parse(value.debut));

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
  const { objective = null, generator = null, briefing = {}, drawings = [], event = null, ...others } = value;
  const stands = objective && (groupIds.has(objective.group) || targets.some((t) => t.id === objective.target));
  // the event goes into addresses: one that is not well formed is worth none, and does not take the rest with it
  if (isEvent(event)) others.event = event;
  return { ...others, format: FORMAT, groups, targets, objective: stands ? objective : null, generator, briefing, drawings };
}

function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
