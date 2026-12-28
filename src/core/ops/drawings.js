/**
 * What the user drew on the map of the page belongs to the mission as its groups do. DCS sees none of it until `write_drawings` puts it on
 * the F10 map, when the file is given.
 */
import { formOf, withForms } from '../f10.js';
import { freeName } from '../edit.js';
import { get, setIn } from '../lua.js';
import { DRAWINGS, VIEWERS_OF_LAYER } from '../meta.js';
import { Refusal } from '../refusal.js';
import { withMeta, withRoot } from '../state.js';
import { LONG_TEXT, METRES, NAME, POINT, TITLE, defineOp, fields } from './define.js';

export const setDrawings = defineOp({
  name: 'set_drawings',
  summary: 'Notes all that is drawn on the map of the page, as layers of Mission Plan: nothing for DCS.',
  input: fields({ layers: DRAWINGS }),
  run({ state }, { layers }) {
    return { state: withMeta(state, { drawings: layers }), changed: [{ kind: 'mission', id: 'drawings' }] };
  },
});

export const showDrawings = defineOp({
  name: 'show_drawings',
  summary: 'Says who sees a layer of the page on the F10 map; `to` null leaves it to the page.',
  input: fields({ layerId: NAME, to: { enum: [...VIEWERS_OF_LAYER, null] } }),
  refuses: [{ code: 'NOT_FOUND', when: 'no layer of the page has this id' }],
  run({ state }, { layerId, to }) {
    if (!state.meta.drawings.some(({ id }) => id === layerId)) throw new Refusal('NOT_FOUND', { kind: 'layer', id: layerId });
    const { [layerId]: before, ...others } = state.meta.drawingsFor ?? {};
    if ((before ?? null) === to) return {};
    const drawingsFor = to === null ? others : { ...others, [layerId]: to };
    return { state: withMeta(state, { drawingsFor }), changed: [{ kind: 'mission', id: 'drawings' }] };
  },
});

const COLOUR = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' };
const SHARE = { type: 'number', minimum: 0, maximum: 1 };
const DRAWING = fields({
  kind: { enum: ['line', 'area', 'circle', 'text'] },
  to: { enum: ['blue', 'red', 'neutrals', 'all'] },
  name: { ...TITLE, minLength: 1 },
  colour: COLOUR,
  'opacity?': SHARE,
  'fill?': { ...fields({ colour: COLOUR, opacity: SHARE }), type: ['object', 'null'] },
  'style?': { enum: ['solid', 'dot', 'dash'] },
  'thicknessPx?': { type: 'integer', minimum: 1, maximum: 40 },
  'points?': { type: 'array', minItems: 2, maxItems: 5000, items: POINT },
  'pos?': POINT,
  'radiusM?': METRES,
  'text?': { ...LONG_TEXT, minLength: 1 },
  'sizePx?': { type: 'integer', minimum: 8, maximum: 100 },
});
/** What each kind cannot do without. */
const NEEDS = { line: ['points'], area: ['points'], circle: ['pos', 'radiusM'], text: ['pos', 'text'] };
const LEAST_OF_AREA = 3;

export const writeDrawings = defineOp({
  name: 'write_drawings',
  summary: 'Puts these drawings on the F10 map in the place of those that it put there before. What the file has of its own stays.',
  input: fields({ drawings: { type: 'array', maxItems: 2000, items: DRAWING } }),
  refuses: [{ code: 'MISSING_FIELD', when: 'a line or an area without points, a circle without its radius, a text without its words' }],
  returns: { names: 'the name of each drawing in the mission, with a number after it when it was taken' },
  run({ state }, { drawings }) {
    drawings.forEach(requireWhole);
    const { root } = state.docs.mission,
      before = state.meta.f10 ?? [];
    if (!drawings.length && !before.length) return { names: [] };
    const formsBeside = (taken) => drawings.map((drawing) => formOf(named(drawing, taken))),
      { root: drawn, forms } = withForms(get(root, 'drawings'), before, formsBeside);
    const names = forms.map(({ name }) => name);
    if (drawn === get(root, 'drawings')) return { names };
    const written = withRoot(state, 'mission', setIn(root, ['drawings'], drawn));
    return { state: withMeta(written, { f10: forms }), changed: [{ kind: 'mission', id: 'drawings' }], names };
  },
});

function requireWhole(drawing, i) {
  const { kind, points } = drawing,
    lacks = NEEDS[kind].find((field) => drawing[field] === undefined);
  if (lacks) throw new Refusal('MISSING_FIELD', { field: `drawings[${i}].${lacks}` });
  if (kind === 'area' && points.length < LEAST_OF_AREA)
    throw new Refusal('BAD_VALUE', { field: `drawings[${i}].points`, minItems: LEAST_OF_AREA });
}

/** The editor gives each drawing a name of its own. */
function named(drawing, taken) {
  const name = freeName(drawing.name, taken);
  taken.add(name);
  return { ...drawing, name };
}
