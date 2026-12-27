/**
 * Two taps in the same place are for the same thing. The first one chooses: the editing bar grows, or the card opens, the map slides to
 * make room, and the finger that comes back would fall on a tool, on a button, or on the ground beside. For a moment, it goes to what it
 * was on. The other way round, a tool that is taken may make the bar smaller: the finger that comes back puts nothing on the map.
 */
import { map, toLatLng } from '../rp.js';
import { pointUnder } from './where.js';

const SAME_PLACE_PX = 24;
const WAIT_MS = 600;             // from the moment the page moved under the finger
const BARS = '.mg-tools, .mg-card-map';

/** @returns {() => void}  to call after each drawing: did the page move under the last tap? */
export function followSecondTaps() {
  const frame = map().getContainer();
  let last = null, isSecond = false, isOurs = false;
  const spotOf = place => {
    const { left, top } = frame.getBoundingClientRect(), { x, y } = map().latLngToContainerPoint(toLatLng(place));
    return { x: x + left, y: y + top };
  };
  /** Where the place of the last tap is now, when it was on the map; and whether the bar or the card is under the finger. */
  const lookUnder = ({ place, x, y }) => {
    const spot = place && spotOf(place), covered = document.elementFromPoint(x, y)?.closest(BARS);
    return `${spot && `${Math.round(spot.x)} ${Math.round(spot.y)}`} ${Boolean(covered)}`;
  };
  const isThere = ({ clientX, clientY }) => Boolean(last) && Math.hypot(clientX - last.x, clientY - last.y) < SAME_PLACE_PX;

  /** Taps the place of the first tap, wherever it is now on the map. */
  const tapAgain = () => {
    last.until = performance.now() + WAIT_MS;
    if (!last.place) return;
    const { x, y } = spotOf(last.place), under = document.elementFromPoint(x, y);
    if (!frame.contains(under)) return;
    isOurs = true;
    under.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window, detail: 1, clientX: x, clientY: y }));
    isOurs = false;
  };

  // not at the click: a button that is off, which may well be what came under the finger, has none
  document.addEventListener('pointerdown', event => { isSecond = isThere(event) && event.timeStamp < last.until; }, true);
  document.addEventListener('pointerup', event => isSecond && isThere(event) && tapAgain(), true);
  document.addEventListener('click', event => {
    if (isOurs || !event.detail) return;                        // a key has no place
    if (isSecond) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const onMap = frame.contains(event.target), place = onMap ? pointUnder(event) : null;
    last = onMap || event.target.closest(BARS) ? { x: event.clientX, y: event.clientY, place, until: 0 } : null;
    if (last) last.seen = lookUnder(last);
  }, true);
  map().on('dragstart zoomstart', () => { last = null; });      // the user moves the map: what is under the finger is what it seems

  return () => {
    const now = last && lookUnder(last);
    if (!last || now === last.seen) return;
    Object.assign(last, { seen: now, until: performance.now() + WAIT_MS });
  };
}
