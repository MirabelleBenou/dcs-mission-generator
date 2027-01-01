/** An operation as a model reads it: its schema in one line, which says as much as the JSON and weighs four times less. No DOM. */

const WORDS = { string: 'text', integer: 'integer', number: 'number', boolean: 'true|false', null: 'null' };

/** « { side: "blue"|"red", units: [{ type: text, count?: integer 1..99 }] } ». @param {object} schema  as `listOperations` gives it */
export function signature(schema) {
  if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join('|');
  const types = [schema.type ?? []].flat();
  if (!types.length) return 'anything';
  return types.map((type) => written(type, schema)).join('|');
}

function written(type, schema) {
  if (type === 'object') return ofObject(schema);
  if (type === 'array') return `[${signature(schema.items ?? {})}]${lengths(schema)}`;
  return `${WORDS[type]}${bounds(schema)}`;
}

/** A point has one word of its own, for it is wanted in many places: the tools say how it is written. */
const isPoint = (properties) => Object.keys(properties).join() === 'x,y';

function ofObject({ properties = {}, required = [], additionalProperties }) {
  if (isPoint(properties)) return 'POINT';
  const fields = Object.entries(properties).filter(([name]) => !ASIDE.includes(name));
  const said = fields.map(([name, schema]) => `${name}${required.includes(name) ? '' : '?'}: ${signature(schema)}`);
  if (typeof additionalProperties === 'object') said.push(`[name]: ${signature(additionalProperties)}`);
  return said.length ? `{ ${said.join(', ')} }` : additionalProperties === false ? '{}' : '{…}';
}

/** What is for the page and its generator alone: notes that DCS never reads. */
const ASIDE = ['touch', 'meta'];

const bounds = ({ minimum, maximum }) => (minimum === undefined && maximum === undefined ? '' : ` ${minimum ?? ''}..${maximum ?? ''}`);
const lengths = ({ minItems, maxItems }) => (maxItems === undefined ? (minItems > 1 ? ` (at least ${minItems})` : '')
  : ` (${minItems ?? 0} to ${maxItems})`);
