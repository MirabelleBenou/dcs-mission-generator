/** Files chosen by the user, and files given to them. */
import { el } from './dom.js';

/**
 * Asks for a file of the device. Nothing happens if the user gives up.
 * @param {string} accept  '.miz' for example
 * @param {(file: File) => void} run
 */
export function chooseFile(accept, run) {
  const input = el('input', { type: 'file', accept, hidden: true, 'data-choose': accept, onchange: () => {
    input.remove();
    if (input.files.length) run(input.files[0]);
  }, oncancel: () => input.remove() });
  document.querySelectorAll('input[data-choose]').forEach(old => old.remove());
  document.body.append(input);          // Safari forgets an input that is not in the page
  input.click();
}

/** The bytes of a file. @param {File} file */
export const bytesOf = async file => new Uint8Array(await file.arrayBuffer());

const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f]+/g;

/** A name that every system accepts. @param {string} name @param {string} otherwise  when nothing is left of it */
export const fileName = (name, otherwise) => name.replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 80)
  || otherwise;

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
