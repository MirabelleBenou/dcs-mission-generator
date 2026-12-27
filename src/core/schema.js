/**
 * Checks a plain JavaScript value against the part of JSON Schema that our operations use:
 * type, enum, properties, required, additionalProperties, items, minItems, maxItems, minimum, maximum, minLength, pattern.
 */

const TYPES = {
  object: (v) => typeof v === 'object' && v !== null && !Array.isArray(v),
  array: Array.isArray,
  string: (v) => typeof v === 'string',
  number: Number.isFinite,
  integer: Number.isSafeInteger,
  boolean: (v) => typeof v === 'boolean',
  null: (v) => v === null,
};

/**
 * The first thing that is wrong, or null.
 * @param {object} schema
 * @param {*} value
 * @param {string} [field]  where the value sits, for the message
 * @returns {{ code: 'BAD_VALUE' | 'UNKNOWN_FIELD' | 'MISSING_FIELD', params: object } | null}
 */
export function problemWith(schema, value, field = '') {
  const types = [schema.type ?? []].flat();
  if (types.length && !types.some((type) => TYPES[type](value))) return bad(field, { type: schema.type });
  if (schema.enum && !schema.enum.includes(value)) return bad(field, { allowed: schema.enum });
  if (typeof value === 'number') return problemWithNumber(schema, value, field);
  if (typeof value === 'string') return problemWithText(schema, value, field);
  if (Array.isArray(value)) return problemWithList(schema, value, field);
  return TYPES.object(value) ? problemWithObject(schema, value, field) : null;
}

function bad(field, params) {
  return { code: 'BAD_VALUE', params: { field, ...params } };
}

function problemWithNumber({ minimum = -Infinity, maximum = Infinity }, value, field) {
  if (value >= minimum && value <= maximum) return null;
  return bad(field, { ...(minimum > -Infinity && { minimum }), ...(maximum < Infinity && { maximum }) });
}

function problemWithText({ minLength = 0, pattern }, value, field) {
  if (value.length < minLength) return bad(field, { minLength });
  return pattern && !new RegExp(pattern, 'u').test(value) ? bad(field, { pattern }) : null;
}

function problemWithList({ items, minItems = 0, maxItems = Infinity }, value, field) {
  if (value.length < minItems || value.length > maxItems) return bad(field, { minItems, ...(maxItems < Infinity && { maxItems }) });
  return items ? first(value, (item, i) => problemWith(items, item, `${field}[${i}]`)) : null;
}

function problemWithObject({ properties = {}, required = [], additionalProperties = true }, value, field) {
  const at = (name) => (field ? `${field}.${name}` : name);
  const missing = required.find((name) => !Object.hasOwn(value, name));
  if (missing) return { code: 'MISSING_FIELD', params: { field: at(missing) } };
  return first(Object.keys(value), (name) => {
    if (Object.hasOwn(properties, name)) return problemWith(properties[name], value[name], at(name));
    if (additionalProperties === false) return { code: 'UNKNOWN_FIELD', params: { field: at(name), allowed: Object.keys(properties) } };
    return additionalProperties === true ? null : problemWith(additionalProperties, value[name], at(name));
  });
}

function first(items, check) {
  for (const [i, item] of items.entries()) {
    const problem = check(item, i);
    if (problem) return problem;
  }
  return null;
}
