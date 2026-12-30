/**
 * The drawings of the F10 map, in the form of the DCS editor. Boxes, ovals and corridors go in as polygons, point by point: what the editor
 * means by the angle or the two radii of its own is seen in no file of ours. Every value here is one that its files hold.
 *
 * @typedef {{ x: number, y: number }} Place
 * @typedef {{ kind: 'line' | 'area' | 'circle' | 'text', to: 'blue' | 'red' | 'neutrals' | 'all', name: string, colour: string,
 *   opacity?: number, fill?: { colour: string, opacity: number } | null, style?: 'solid' | 'dot' | 'dash', thicknessPx?: number,
 *   points?: Place[], pos?: Place, radiusM?: number, text?: string, sizePx?: number }} Drawing  colours are « #rrggbb »
 */
import { append, fromJS, get, isTable, keys, list, removeIn, renumber, sameValue, setIn } from './lua.js';

const LAYERS = ['Red', 'Blue', 'Neutral', 'Common', 'Author'];
const VIEWERS = ['Observer', 'Instructor', 'ForwardObserver', 'Spectrator', 'ArtilleryCommander', 'Pilot'];
const LAYER_OF = { blue: 'Blue', red: 'Red', neutrals: 'Neutral', all: 'Common' };
const STYLE_OF = { solid: 'solid', dot: 'dot', dash: 'dotdash' };
const FONT = 'DejaVuLGCSansCondensed.ttf';
const BORDER_PX = 4;
const USUAL = { opacity: 1, style: 'solid', thicknessPx: 8, sizePx: 24 };

/** The part of a mission that holds them, with nothing drawn. */
export function noDrawings() {
  const nobody = () => ({ Neutral: false, Blue: false, Red: false });
  return {
    layers: LAYERS.map((name) => ({ name, visible: true, objects: {} })),
    options: { hiddenOnF10Map: Object.fromEntries(VIEWERS.map((viewer) => [viewer, nobody()])) },
  };
}

const twoDigits = (share) =>
  Math.round(Math.min(1, Math.max(0, share)) * 255)
    .toString(16)
    .padStart(2, '0');
const colourText = (colour, opacity) => `0x${colour.slice(1).toLowerCase()}${twoDigits(opacity)}`;
/** To the centimetre: a freehand line has hundreds of points. */
const round = (metres) => Math.round(metres * 100) / 100;

/** One drawing as the editor writes it. @param {Drawing} drawing */
export function formOf(drawing) {
  const { kind, to, name, colour, opacity, style, thicknessPx, points, pos = points[0], ...more } = { ...USUAL, ...drawing };
  const place = { visible: true, name, layerName: LAYER_OF[to], mapX: round(pos.x), mapY: round(pos.y) },
    ink = { colorString: colourText(colour, opacity) },
    filled = { fillColorString: colourText(more.fill?.colour ?? colour, more.fill?.opacity ?? 0) };
  if (kind === 'text') {
    const letters = { text: more.text, fontSize: more.sizePx, font: FONT, angle: 0, borderThickness: BORDER_PX };
    return { ...place, primitiveType: 'TextBox', ...ink, ...filled, ...letters };
  }
  const line = { ...place, ...ink, thickness: thicknessPx, style: STYLE_OF[style] };
  if (kind === 'circle') return { ...line, primitiveType: 'Polygon', polygonMode: 'circle', radius: round(more.radiusM), ...filled };
  const around = points.map(({ x, y }) => ({ x: round(x - pos.x), y: round(y - pos.y) }));
  if (kind === 'line') return { ...line, primitiveType: 'Line', lineMode: 'segments', closed: false, points: around };
  return { ...line, primitiveType: 'Polygon', polygonMode: 'free', points: [...around, around[0]], ...filled };
}

/**
 * The part of a mission with these forms in the place of ours: `before` is what we wrote the last time. What somebody drew in the DCS
 * editor is not touched, nor what he changed of ours since: it is his.
 * @param {object | undefined} root  `drawings` of the mission
 * @param {object[]} before
 * @param {(names: Set<string>) => object[]} formsBeside  the new ones, given the names that are taken
 * @returns {{ root: object | undefined, forms: object[] }}  the same root when nothing changes
 */
export function withForms(root, before, formsBeside) {
  const ours = before.map((form) => fromJS(form)),
    table = isTable(root) ? root : fromJS(noDrawings());
  let layers = get(table, 'layers') ?? fromJS([]);
  const held = (at) => objectsOf(get(layers, at)),
    bare = new Map(keys(layers).map((at) => [at, without(held(at), ours)])), // by its key: a file does not write them in order
    forms = formsBeside(new Set([...bare.values()].flatMap(list).map((item) => get(item, 'name'))));
  const same = forms.length === ours.length && forms.every((form, i) => sameValue(fromJS(form), ours[i])),
    found = [...bare].reduce((sum, [at, objects]) => sum + held(at).keys.length - objects.keys.length, 0);
  if (same && found === ours.length) return { root, forms };
  for (const name of new Set(forms.map(({ layerName }) => layerName)))
    if (!list(layers).some((layer) => get(layer, 'name') === name)) [layers] = append(layers, { name, visible: true, objects: {} });
  const drawn = keys(layers).reduce((all, at) => {
    const mine = forms.filter(({ layerName }) => layerName === get(all, at, 'name')),
      objects = mine.reduce((next, form) => append(next, form)[0], bare.get(at) ?? fromJS({}));
    return objects.keys.length || held(at).keys.length ? setIn(all, [at, 'objects'], objects) : all;
  }, layers);
  return { root: setIn(table, ['layers'], drawn), forms };
}

function objectsOf(layer) {
  const objects = get(layer, 'objects');
  return isTable(objects) ? objects : fromJS({});
}

/** The list without these, its other keys as they are: the editor writes them in an order of its own. DCS wants no hole, though. */
function without(objects, ours) {
  const wrong = keys(objects).filter((key) => ours.some((form) => sameValue(form, get(objects, key)))),
    left = wrong.reduce((next, key) => removeIn(next, [key]), objects);
  return left === objects || Math.max(0, ...keys(left)) === keys(left).length ? left : renumber(left);
}
