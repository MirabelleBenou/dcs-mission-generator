/**
 * A place that is refused, or whose ground is not the usual one, is not the end of it: the closest free one shows on the map, with its way,
 * a touch away.
 */
import { el, icon } from '../dom.js';
import { t } from '../i18n.js';
import { message } from '../kit.js';
import { refusalText } from '../refusals.js';
import { isInSight, leaflet, map, overlay, showOnMap, toLatLng } from '../rp.js';
import { wayText } from '../units.js';
import { INK, PAPER } from './look.js';
import { markLayer } from './marks.js';
import { closestRoom } from './room.js';
import { where } from './where.js';

const PLACES = ['BAD_GROUND', 'OUTSIDE_THEATRE'];
const SIZE_PX = 48;
const MESSAGE_PX = 130;               // the message stands above the bar, on four lines on a phone
const STROKES = [{ color: PAPER, weight: 7, opacity: .85 }, { color: INK, weight: 3, dashArray: '2 7' }];

/** The closest free place around, which takes it all when one does anywhere; or null. */
export const roomAround = (store, pos, { wholeAt = null, ...order }) =>
  (wholeAt && closestRoom(store, pos, { ...order, operationsAt: wholeAt })) || closestRoom(store, pos, order);

/**
 * Says why a place is refused and, when another one takes the same thing around, offers it.
 * @param {import('../session.js').Session} session
 * @param {{ code: string, params: Object }} error
 * @param {{ x: number, y: number } | null} pos  the place that was refused, or null for what has none of its own: a base
 * @param {import('./room.js').Order & { done?: (results: Object[]) => void, why?: string }} order  `why`: the sentence, when it is not that
 *   of the refusal
 */
export function refuseAndOffer(session, error, pos, { why = refusalText(error), done = () => {}, ...order }) {
  const { code } = error.code === 'OPERATION_FAILED' ? error.params : error;
  const room = pos && PLACES.includes(code) && roomAround(session.store, pos, order);
  if (!room) return void message(why, { kind: 'error' });
  offerPlace(session, { from: pos, to: room.spot, why, take() {
    const result = session.run('apply_batch', { label: order.label, operations: room.operations }, order.label);
    if (result.ok) done(result.results);
  } });
}

/**
 * Something stands where the ground is not the usual one: `said` says so and, with a free place around, that one is offered.
 * @param {import('../session.js').Session} session
 * @param {{ said: string, from: { x: number, y: number }, room: ReturnType<typeof closestRoom>, label: string, isNew?: boolean,
 *   done?: (results: Object[]) => void }} what  `isNew`: what is taken there takes the place of the step of undo that put it
 */
export function sayUnusual(session, { said, from, room, label, isNew = false, done = () => {} }) {
  if (!room) return void message(said, { kind: 'info' });
  const { store } = session, left = store.state;
  offerPlace(session, { from, to: room.spot, why: said, isThere: true, take() {
    if (store.state !== left) return;                    // the message may outlive what it speaks of
    const asked = { label, operations: room.operations };
    const result = isNew ? store.amend('apply_batch', asked, label) : session.run('apply_batch', asked, label);
    if (result.ok) done(result.results);
  } });
}

/**
 * @param {import('../session.js').Session} session
 * @param {{ from: Object, to: import('./room.js').Spot, why: string, isTarget?: boolean, isThere?: boolean, take: () => void }} offer
 *   `why` the offer is made; `isTarget`: something that is there already is marked, nothing is put; `isThere`: the thing is where the
 *   finger was, nothing was refused
 */
export function offerPlace(session, { from, to, why, isTarget = false, isThere = false, take }) {
  session.offer.set(Object.freeze({ from, to, isTarget, isThere, take }));
  if (!isInSight([to], MESSAGE_PX)) showOnMap([from, to], map().getZoom(), MESSAGE_PX);
  const text = t(isTarget ? 'offer.target' : to.isOnRoad ? 'offer.onRoad' : 'offer.place', { way: wayText(from, to) });
  message(`${why} ${text}`, { kind: isThere ? 'info' : 'error', action: { label: verbOf({ isTarget }), run: take } });
}

const verbOf = ({ isTarget }) => t(isTarget ? 'offer.take.target' : 'offer.take');

/** The line that goes from the finger to the place, and the mark to touch there. */
export function offerLayer() {
  const marks = markLayer('offers', 660, 'mg-mark mg-offer-mark'), lines = overlay('offer', 636), { pane } = lines.options;
  lines.getPane().style.pointerEvents = 'none';
  let drawn = null;

  return {
    draw({ offer = null, editing }) {
      const shown = editing ? offer : null;
      if (shown !== drawn) {
        lines.clearLayers();
        const ends = shown && [shown.from, shown.to].map(toLatLng);
        if (shown) STROKES.forEach(stroke => leaflet().polyline(ends, { pane, interactive: false, ...stroke }).addTo(lines));
        drawn = shown;
      }
      marks.draw(new Map(shown ? marksOf(shown) : []));
    },
  };
}

function marksOf(offer) {
  const { from, to } = offer;
  const way = wayText(from, to), { x } = map().latLngToContainerPoint(where(to).at), isAtRight = x > map().getSize().x / 2;
  const disc = el('span', { class: 'mg-offer' }, icon('check')), words = el('b', {}, way);
  return [
    ...(offer.isThere ? [] : [['refused', { at: where(from).at, html: '<span class="mg-offer-no">×</span>', size: 24 }]]),
    ['offer', { at: where(to).at, html: disc.outerHTML + words.outerHTML, size: SIZE_PX, grip: 'offer', look: isAtRight ? 'mg-left' : '',
      title: t('offer.mark', { verb: verbOf(offer), way }), focusable: true }],
  ];
}
