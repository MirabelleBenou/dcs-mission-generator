/**
 * The maps that the page gives to the briefing screen of DCS: one for each side, beside the pictures that the mission has of its own. The
 * mission names a picture by a key, as it does the files of its triggers.
 */
import { addEntry } from '../dictionary.js';
import { append, fromJS, get, isTable, keys, list, relist, setIn } from '../lua.js';
import { Refusal } from '../refusal.js';
import { withRoot } from '../state.js';
import { RESOURCE_FOLDER, dropFileKey } from '../triggers/texts.js';
import { storedEntry } from '../zip.js';
import { defineOp, fields } from './define.js';

const MAPS = {
  blue: { file: 'mission_generator_map_blue.png', shownIn: 'pictureFileNameB' },
  red: { file: 'mission_generator_map_red.png', shownIn: 'pictureFileNameR' },
};
const KEY_STEM = 'ResKey_ImageBriefing';
/** A file in base64 whose first bytes are those of a PNG. */
const PNG = { type: ['string', 'null'], pattern: '^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$' };

export const setBriefingMaps = defineOp({
  name: 'set_briefing_maps',
  summary:
    'Puts a map among the pictures of the briefing of a side, a PNG in base64, in the place of the one that it put there before; null ' +
    'takes it away. The pictures that the file has of its own stay.',
  input: fields({ 'blue?': PNG, 'red?': PNG }),
  run({ state }, maps) {
    const next = Object.keys(maps).reduce((before, side) => withMap(before, side, maps[side]), state);
    return next === state ? {} : { state: next, changed: [{ kind: 'mission', id: 'briefing' }] };
  },
});

function withMap(state, side, png) {
  const { file, shownIn } = MAPS[side],
    path = RESOURCE_FOLDER + file,
    old = state.files.find(({ name }) => name === path),
    key = keyOf(state, file);
  if (png === null) return old || key ? withoutMap(state, path, key) : state;
  const entry = storedEntry(path, bytesOf(png, side)),
    isSame = old && old.crc === entry.crc && old.size === entry.size,
    others = state.files.filter((one) => one !== old);
  const held = isSame ? state : withFiles(state, [...others, entry]);
  return key ? shown(held, shownIn, key) : shown(...addKey(held, shownIn, file));
}

function addKey(state, shownIn, file) {
  const [named, key] = addEntry(state, 'mapResource', KEY_STEM, file);
  return [named, shownIn, key];
}

function keyOf({ docs: { mapResource } }, file) {
  return mapResource && keys(mapResource.root).find((key) => get(mapResource.root, key) === file);
}

/** The state where this side sees the picture of this key. An old mission has one key where the others have a list. */
function shown(state, shownIn, key) {
  const { root } = state.docs.mission,
    old = get(root, shownIn),
    pictures = isTable(old) ? old : fromJS(old ? [old] : []);
  if (list(pictures).includes(key)) return state;
  return withRoot(state, 'mission', setIn(root, [shownIn], append(pictures, key)[0]));
}

/** Taken away from both sides: somebody may have shown it to the other one in the DCS editor. */
function withoutMap(state, path, key) {
  const { root } = state.docs.mission,
    hidden = Object.values(MAPS).reduce((next, { shownIn }) => withoutPicture(next, shownIn, key), root),
    bare = withRoot(key ? dropFileKey(state, key) : state, 'mission', hidden);
  return withFiles(
    bare,
    bare.files.filter(({ name }) => name !== path),
  );
}

function withoutPicture(root, shownIn, key) {
  const pictures = get(root, shownIn);
  if (!isTable(pictures) || !list(pictures).includes(key)) return root;
  const left = list(pictures).filter((one) => one !== key);
  return setIn(root, [shownIn], relist(pictures, left));
}

const withFiles = (state, files) => Object.freeze({ ...state, files: Object.freeze(files) });

function bytesOf(png, side) {
  if (png.length % 4) throw new Refusal('BAD_VALUE', { field: side, multipleOf: 4 });
  return Uint8Array.from(atob(png), (letter) => letter.charCodeAt(0));
}
