/**
 * What the page keeps on the device: the terrain files and the missions being worked on. Big things, so in IndexedDB; the small
 * settings are kept by the Route Planner. Each function rejects with a DeviceError when the browser will not keep anything, or has no
 * room left.
 */

const NAME = 'mission-generator';
const VERSION = 1;
const STORES = ['terrain', 'work'];

/** `code`: 'noRoom', or 'noStorage' when the browser keeps nothing (a private window, a setting). */
export class DeviceError extends Error {
  /** @param {unknown} cause */
  constructor(cause) {
    super(String(cause));
    this.name = 'DeviceError';
    this.code = cause?.name === 'QuotaExceededError' ? 'noRoom' : 'noStorage';
  }
}

let opening = null;

function database() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => STORES.forEach(name => request.result.createObjectStore(name));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  opening.catch(() => { opening = null; });
  return opening;
}

/** Runs one request in a transaction of its own; it is done once the transaction is written, not before. */
async function ask(store, mode, makeRequest) {
  try {
    const transaction = (await database()).transaction(store, mode);
    return await new Promise((resolve, reject) => {
      const request = makeRequest(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } catch (error) {
    throw new DeviceError(error);
  }
}

/** The value kept under a key, or undefined. @param {'terrain'|'work'} store @param {string} key */
export const readKept = (store, key) => ask(store, 'readonly', kept => kept.get(key));
/** Every value of a store. @param {'terrain'|'work'} store @returns {Promise<Object[]>} */
export const readAllKept = store => ask(store, 'readonly', kept => kept.getAll());
/** @param {'terrain'|'work'} store @param {string} key @param {*} value */
export const keep = (store, key, value) => ask(store, 'readwrite', kept => kept.put(value, key));
/**
 * Keeps a value unless `isOther(old)` says that somebody else wrote there since: nothing is written then.
 * @returns {Promise<Object | null>}  the value of the other, or null once ours is written
 */
export async function keepUnless(store, key, value, isOther) {
  let other = null;
  await ask(store, 'readwrite', kept => {
    const reading = kept.get(key);
    reading.onsuccess = () => {
      if (reading.result && isOther(reading.result)) other = reading.result;
      else kept.put(value, key);
    };
    return reading;
  });
  return other;
}
/** @param {'terrain'|'work'} store @param {string} key */
export const forget = (store, key) => ask(store, 'readwrite', kept => kept.delete(key));
/** Forgets a value unless `isOther(now)` says that somebody else wrote there since. */
export const forgetUnless = (store, key, isOther) => ask(store, 'readwrite', kept => {
  const reading = kept.get(key);
  reading.onsuccess = () => reading.result && !isOther(reading.result) && kept.delete(key);
  return reading;
});
/** How many values a store has, or has under this key, without reading them. @param {'terrain'|'work'} store @param {string} [key] */
export const countKept = (store, key) => ask(store, 'readonly', kept => kept.count(key));

// ---- what each tab has open

const LOCK = `${NAME}.open.`;
let letGo = () => {};

/** Tells the other tabs which work this one has open, or none with undefined. It ends by itself when the tab goes. */
export function holdOpen(id) {
  letGo();
  letGo = () => {};
  if (!id || !navigator.locks) return;
  const over = new Promise(done => { letGo = done; });
  navigator.locks.request(LOCK + id, { mode: 'shared' }, () => over).catch(() => {});
}

/** The works that a tab has open, this one or another; none where the browser cannot tell. @returns {Promise<Set<string>>} */
export async function openAnywhere() {
  try {
    const { held } = await navigator.locks.query();
    return new Set(held.filter(({ name }) => name.startsWith(LOCK)).map(({ name }) => name.slice(LOCK.length)));
  } catch {
    return new Set();
  }
}
