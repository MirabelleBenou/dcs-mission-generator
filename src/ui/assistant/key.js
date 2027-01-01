/**
 * The key of the user. It lives in this closure, and on the device when the box is ticked: never in the mission, nor in what the page
 * writes, says or hands over. Nobody reads it but the service that puts it in the header of its request. No DOM.
 */

const PLACE = 'claude_key_v1';
/** Written and taken away at once: the other windows of the page hear of it, and forget theirs. */
const FORGOTTEN = 'claude_key_forgotten_v1';
/** What a header can carry; the keys of the service are longer than that, and begin all alike. */
const RE_KEY = /^sk-ant-[\x21-\x7e]{20,300}$/;
const RE_INSIDE = /sk-ant-[\w-]{20,}/;

/** Is there a key in a text that is about to go out, or to be shown? */
export const holdsKey = (text) => RE_INSIDE.test(text);

/**
 * @param {Storage | null} storage  that of the device, or null where there is none
 * @param {{ hear?: (listener: (event: { key: string | null, newValue: string | null }) => void) => void,
 *   onForgotten?: () => void }} [windows]
 *   `hear`: what another window of the page does to the device; `onForgotten`: the key was erased there
 * @returns {{ has: () => boolean, isKept: () => boolean, read: () => string | null, take: (typed: string, isToKeep: boolean) => boolean,
 *   forget: () => void }}  `take` gives false for what cannot be a key
 */
export function createKeyring(storage, { hear, onForgotten = () => {} } = {}) {
  const device = (work) => {
    try {
      return work(storage);
    } catch {
      return null;                                            // a browser that keeps nothing: the key lasts as long as the page
    }
  };
  let key = device((kept) => kept?.getItem(PLACE)) || null, isKept = key !== null;
  const drop = () => {
    key = null;
    isKept = false;
    device((kept) => kept?.removeItem(PLACE));
  };
  hear?.(({ key: place, newValue }) => {
    if (place !== FORGOTTEN || newValue === null || key === null) return;
    drop();
    onForgotten();
  });
  return {
    has: () => key !== null,
    isKept: () => isKept,
    read: () => key,
    take(typed, isToKeep) {
      const text = typed.trim();
      if (!RE_KEY.test(text)) return false;
      key = text;
      device((kept) => kept?.removeItem(PLACE));
      isKept = isToKeep && Boolean(device((kept) => {
        kept.setItem(PLACE, text);
        return kept.getItem(PLACE) === text;
      }));
      return true;
    },
    /** Here, on the device, and in the other windows of the page. */
    forget() {
      drop();
      device((kept) => {
        kept?.setItem(FORGOTTEN, String(Date.now()));
        kept?.removeItem(FORGOTTEN);
      });
    },
  };
}
