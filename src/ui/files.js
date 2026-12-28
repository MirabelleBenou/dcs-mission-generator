/** Files chosen by the user, and files given to them. */
import { el } from './dom.js';

/**
 * Asks for a file of the device. Nothing happens if the user gives up.
 * @param {string} accept  '.miz' for example
 * @param {(file: File | File[]) => void} run  hears of the file, or of all of them with `many`
 * @param {{ many?: boolean }} [options]
 */
export function chooseFile(accept, run, { many = false } = {}) {
  const input = el('input', { type: 'file', accept, multiple: many, hidden: true, 'data-choose': accept, onchange: () => {
    input.remove();
    if (input.files.length) run(many ? [...input.files] : input.files[0]);
  }, oncancel: () => input.remove() });
  document.querySelectorAll('input[data-choose]').forEach(old => old.remove());
  document.body.append(input);          // Safari forgets an input that is not in the page
  input.click();
}

/** The bytes of a file. @param {File} file */
export const bytesOf = async file => new Uint8Array(await file.arrayBuffer());

const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f]+/g;

/** A name that every system accepts. @param {string} name @param {string} otherwise  when nothing is left of it */
export const fileName = (name, otherwise) => [...name.replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '')]
  .slice(0, 80).join('') || otherwise;

/** The day and the hour that we put behind a name, and what a browser adds when the folder has that file already. */
const DATED = /_\d{4}-\d\d-\d\d_\d{4}(?: ?\(\d+\))?$/;

/**
 * « Tonnerre_lointain_2026-12-28_0745 »: two files of one mission never have the same name, and the last one is easy to find. What comes
 * from a file keeps the name of that file, with one day and one hour behind it, however many times it was given.
 * @param {{ title: string, opened: string }} names  the title of the mission, and the name of its file without the extension, or ''
 * @param {Date} at  told in the hour of the device
 */
export function datedName({ title, opened }, at) {
  const two = number => String(number).padStart(2, '0');
  const day = [at.getFullYear(), two(at.getMonth() + 1), two(at.getDate())].join('-');
  const name = opened ? fileName(opened.replace(DATED, ''), 'mission') : joined(fileName(title, 'mission'));
  return `${name}_${day}_${two(at.getHours())}${two(at.getMinutes())}`;
}

/** The same name without spaces, as those of DCS are written. */
export const joined = name => name.replaceAll(' ', '_');

/**
 * Hands a file to the user, as a download.
 * @param {string} name
 * @param {Uint8Array|string} content
 * @param {string} [type]
 */
export function giveFile(name, content, type = 'application/octet-stream') {
  const address = URL.createObjectURL(new Blob([content], { type }));
  const link = el('a', { href: address, download: name, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 60000);
}
