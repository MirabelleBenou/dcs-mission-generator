/** What the hand takes hold of besides the units: the handle that turns what is in hand, and the place that is offered. */
import { listenToKeys } from '../map/hands.js';
import { wayText } from '../units.js';
import { el, icon } from '../dom.js';
import { t } from '../i18n.js';
import { say } from './card.js';
import { toView } from './ground.js';
import { RADIANS } from './vectors.js';

const TURN_PX = 84, LEAST_PX = 62;             // from the middle of the thing: the finger must not cover it
const EDGE_PX = 30, CLEAR_PX = 26;             // from the edges of the picture, and from the circle
const TRIES = 9;

/**
 * @param {{ hold: (event: PointerEvent) => void, nudge: (grip: string) => Object | null, take: () => void }} acts  `hold`: a finger is
 *   down on the handle; `take`: puts the thing at the place that is offered
 */
export function createHandles({ hold, nudge, take }) {
  const stem = el('i', { class: 'mg-3d-stem' });
  const turn = el('button', { type: 'button', class: 'mg-3d-turn', 'data-grip': 'heading', onpointerdown: hold }, icon('heading'));
  const way = el('b');
  const offered = el('button', { type: 'button', class: 'mg-3d-offer', 'data-grip': 'offer', onclick: take }, icon('check'), way);
  const refused = el('span', { class: 'mg-3d-refused', 'aria-hidden': 'true' }, '×');
  const element = el('div', { class: 'mg-3d-marks' }, stem, turn, refused, offered);
  listenToKeys(element, grip => grip === 'offer' && take(), nudge);
  const put = (mark, [x, y], more = '') => { mark.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)${more}`; };

  /** The handle stands ahead of the thing, outside of its circle, and always in the picture. */
  const placeTurn = (camera, turning, bottomPx) => {
    const { x, z, headingDeg, outM } = turning, spotAt = far => {
      const [east, south] = [x + Math.sin(headingDeg * RADIANS) * far, z - Math.cos(headingDeg * RADIANS) * far];
      return camera.toScreen([east, camera.ground.heightAt(east, south) * camera.stretch, south]);
    };
    const from = spotAt(0), pixels = to => Math.hypot(to[0] - from[0], to[1] - from[1]);
    let far = Math.max(outM + CLEAR_PX * camera.metresAt(from[2]), TURN_PX * camera.metresAt(from[2]));
    if (pixels(spotAt(far)) < LEAST_PX) far *= Math.min(4, LEAST_PX / Math.max(1, pixels(spotAt(far))));       // seen from low
    const { width, height } = camera, isIn = ([left, top, ahead]) => ahead > 0 && left > EDGE_PX && left < width - EDGE_PX && top > EDGE_PX
      && top < height - bottomPx - EDGE_PX;
    for (let i = 0; i < TRIES && !isIn(spotAt(far)); i++) far *= 0.85;
    const to = spotAt(far), angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    put(turn, to, ` translate(-50%, -50%) rotate(${angle + Math.PI / 2}rad)`);
    put(stem, from, ` rotate(${angle}rad)`);
    stem.style.width = `${Math.round(pixels(to))}px`;
    return from[2] > 0;
  };

  return {
    element,
    /**
     * @param {import('./camera.js').Camera} camera
     * @param {{ turning: { x: number, z: number, headingDeg: number, outM: number } | null, offer: import('../session.js').Offer | null,
     *   centre: { x: number, y: number }, bottomPx: number }} what  `outM`: from the thing to the edge of its circle, ahead of it;
     *   `bottomPx`: how much of the picture is covered from below
     */
    place(camera, { turning, offer, centre, bottomPx }) {
      const isTurning = turning !== null && placeTurn(camera, turning, bottomPx);
      turn.hidden = stem.hidden = !isTurning;
      if (isTurning) turn.title = t('map.turn', { n: Math.round(turning.headingDeg) });
      const spotOf = point => {
        const { x, z } = toView(centre, point);
        return camera.toScreen([x, camera.ground.heightAt(x, z) * camera.stretch, z]);
      };
      for (const [mark, point] of [[refused, offer?.isThere ? null : offer?.from], [offered, offer?.to]]) {
        const spot = point && spotOf(point);
        mark.hidden = !spot || spot[2] <= 0;
        if (!mark.hidden) put(mark, spot, mark === offered ? ' translate(-50%, -100%)' : ' translate(-50%, -50%)');
      }
      if (offer) {
        say(way, wayText(offer.from, offer.to));
        offered.title = t('offer.mark', { verb: t('offer.take'), way: way.textContent });
      }
    },
  };
}
