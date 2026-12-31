/** A place that is refused is not the end of it: the closest one that takes the same thing shows on the map, with its way, a touch away. */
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
  const { wholeAt } = order;
  const room = pos && PLACES.includes(code) && ((wholeAt && closestRoom(session.store, pos, { ...order, operationsAt: wholeAt }))
    || closestRoom(session.store, pos, order));
  if (!room) return void message(why, { kind: 'error' });
  offerPlace(session, { from: pos, to: room.spot, why, take() {
    const result = session.run('apply_batch', { label: order.label, operations: room.operations }, order.label);
    if (result.ok) done(result.results);
  } });
}

/**
 * @param {import('../session.js').Session} session
 * @param {{ from: Object, to: import('./room.js').Spot, why: string, isTarget?: boolean, take: () => void }} offer  `why` nothing goes
 *   where the finger was; `isTarget`: something that is there already is marked, nothing is put
 */
export function offerPlace(session, { from, to, why, isTarget = false, take }) {
  session.offer.set(Object.freeze({ from, to, isTarget, take }));
  if (!isInSight([to], MESSAGE_PX)) showOnMap([from, to], map().getZoom(), MESSAGE_PX);
  const text = t(isTarget ? 'offer.target' : to.isOnRoad ? 'offer.onRoad' : 'offer.place', { way: wayText(from, to) });
  message(`${why} ${text}`, { kind: 'error', action: { label: verbOf({ isTarget }), run: take } });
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
    ['refused', { at: where(from).at, html: '<span class="mg-offer-no">×</span>', size: 24 }],
    ['offer', { at: where(to).at, html: disc.outerHTML + words.outerHTML, size: SIZE_PX, grip: 'offer', look: isAtRight ? 'mg-left' : '',
      title: t('offer.mark', { verb: verbOf(offer), way }), focusable: true }],
  ];
}
