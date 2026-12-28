/** From a drawing that we made to a PNG, by the canvas of the browser. */

const HEAD = 'data:image/png;base64,';

/** @param {string} svg */
export const addressOf = svg => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/**
 * @param {string} svg
 * @param {number} sizePx  of its sides, as it says them itself
 * @returns {Promise<string>}  in base64; it fails where the browser does not draw it, or does not give it back
 */
export async function pngOf(svg, sizePx) {
  const image = new Image(sizePx, sizePx);
  image.src = addressOf(svg);
  await image.decode();
  const canvas = Object.assign(document.createElement('canvas'), { width: sizePx, height: sizePx });
  canvas.getContext('2d').drawImage(image, 0, 0, sizePx, sizePx);
  const address = canvas.toDataURL('image/png');
  if (!address.startsWith(HEAD)) throw new Error('the browser gave no PNG');
  return address.slice(HEAD.length);
}
