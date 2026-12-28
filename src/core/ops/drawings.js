/**
 * What the user drew on the map of the page belongs to the mission as its groups do. DCS sees none of it until `write_drawings` puts it on
 * the F10 map, when the file is given.
 */
import { formOf, withForms } from '../f10.js';
import { freeName } from '../edit.js';
import { get, setIn } from '../lua.js';
import { DRAWINGS, VIEWERS_OF_LAYER } from '../meta.js';
import { Refusal } from '../refusal.js';
import { problemWith } from '../schema.js';
import { withMeta, withRoot } from '../state.js';
import { LONG_TEXT, METRES, NAME, POINT, TITLE, defineOp, fields } from './define.js';

const { items: LAYER } = DRAWINGS;
/** `to` null: nobody has chosen yet, and it is for nobody until then. */
const LAYERS = { ...DRAWINGS, items: { ...LAYER, properties: { ...LAYER.properties, to: { enum: [...VIEWERS_OF_LAYER, null] } } } };

export const setDrawings = defineOp({
  name: 'set_drawings',
  summary: 'Notes all that is drawn on the map of the page, as layers of Mission Plan, each with who it is for (`to`): nothing for DCS.',
  input: fields({ layers: LAYERS }),
  run({ state }, { layers }) {
    return { state: withMeta(state, { drawings: layers }), changed: [{ kind: 'mission', id: 'drawings' }] };
  },
});

export const showDrawings = defineOp({
  name: 'show_drawings',
  summary: 'Says who a layer of the page is for, in all that is given: a side, everybody or nobody.',
  input: fields({ layerId: NAME, to: { enum: VIEWERS_OF_LAYER } }),
  refuses: [{ code: 'NOT_FOUND', when: 'no layer of the page has this id' }],
  run({ state }, { layerId, to }) {
    const { drawings } = state.meta,
      isIt = ({ id }) => id === layerId; // a file that somebody changed may have two of them: they go together
    if (!drawings.some(isIt)) throw new Refusal('NOT_FOUND', { kind: 'layer', id: layerId });
    if (drawings.filter(isIt).every((layer) => layer.to === to)) return {};
    const said = drawings.map((layer) => (isIt(layer) ? { ...layer, to } : layer));
    return { state: withMeta(state, { drawings: said }), changed: [{ kind: 'mission', id: 'drawings' }] };
  },
});

const COLOUR = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' };
const SHARE = { type: 'number', minimum: 0, maximum: 1 };
/** Beyond, nobody would find his way on the F10 map, and we have seen no file of the editor with as many. */
export const MOST_DRAWINGS = 2000;
export const MOST_POINTS = 5000;
const DRAWING = fields({
  kind: { enum: ['line', 'area', 'circle', 'text'] },
  to: { enum: ['blue', 'red', 'neutrals', 'all'] },
  name: { ...TITLE, minLength: 1 },
  colour: COLOUR,
  'opacity?': SHARE,
  'fill?': { ...fields({ colour: COLOUR, opacity: SHARE }), type: ['object', 'null'] },
  'style?': { enum: ['solid', 'dot', 'dash'] },
  'thicknessPx?': { type: 'integer', minimum: 1, maximum: 40 },
  'points?': { type: 'array', minItems: 2, maxItems: MOST_POINTS, items: POINT },
  'pos?': POINT,
  'radiusM?': METRES,
  'text?': { ...LONG_TEXT, minLength: 1 },
  'sizePx?': { type: 'integer', minimum: 8, maximum: 100 },
});
/** What each kind cannot do without. */
const NEEDS = { line: ['points'], area: ['points'], circle: ['pos', 'radiusM'], text: ['pos', 'text'] };
const LEAST_OF_AREA = 3;

/** Can this one be written? The answer of `write_drawings`, for whoever would rather leave one out than be refused all of them. */
export const canWriteDrawing = (drawing) =>
  !problemWith(DRAWING, drawing) &&
  NEEDS[drawing.kind].every((field) => drawing[field] !== undefined) &&
  (drawing.kind !== 'area' || drawing.points.length >= LEAST_OF_AREA);

export const writeDrawings = defineOp({
  name: 'write_drawings',
  summary: 'Puts these drawings on the F10 map in the place of those that it put there before. What the file has of its own stays.',
  input: fields({ drawings: { type: 'array', maxItems: MOST_DRAWINGS, items: DRAWING } }),
  refuses: [{ code: 'MISSING_FIELD', when: 'a line or an area without points, a circle without its radius, a text without its words' }],
  returns: { names: 'the name of each drawing in the mission, with a number after it when it was taken' },
  run({ state }, { drawings }) {
    drawings.forEach(requireWhole);
    const { root } = state.docs.mission,
      before = (state.meta.f10 ?? []).filter(isOurForm);
    if (!drawings.length && !before.length) return { names: [] };
    const formsBeside = (taken) => drawings.map((drawing) => formOf(named(drawing, taken))),
      { root: drawn, forms } = withForms(get(root, 'drawings'), before, formsBeside);
    const names = forms.map(({ name }) => name);
    if (drawn === get(root, 'drawings')) return { names };
    const written = withRoot(state, 'mission', setIn(root, ['drawings'], drawn));
    return { state: withMeta(written, { f10: forms }), changed: [{ kind: 'mission', id: 'drawings' }], names };
  },
});

/** What was noted comes from a file, that anybody may have changed: what could not be ours is only forgotten. */
function isOurForm(form) {
  const isPlain = (value) =>
    typeof value === 'object' ? value !== null && Object.values(value).every(isPlain) : typeof value !== 'number' || Number.isFinite(value);
  return typeof form.layerName === 'string' && isPlain(form);
}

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
