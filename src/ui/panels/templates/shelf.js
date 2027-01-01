/**
 * « Les miens »: the templates of the user, kept on the device with the small settings of the page. They are read again each time, since
 * another tab may have changed them; what another version of the page wrote and this one cannot read stays there as it is.
 *
 * @typedef {import('../../../core/templates-own.js').OwnTemplate | import('../../../core/ensembles.js').Ensemble} OwnTemplate
 */
import { freeName } from '../../../core/edit.js';
import { loadTables } from '../../../core/tables.js';
import { asTemplate, isOwnId, problemOf } from '../../../core/templates-own.js';
import { findEnsemble } from '../../../engine/ensembles.js';
import { findTemplate } from '../../../engine/templates.js';
import { newId } from '../../app.js';

const KEY = 'templates_v1';
/** When the device keeps nothing, they last as long as the page. */
let inMemory = null;

function readAll() {
  if (inMemory) return inMemory;
  try {
    const all = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}

function writeAll(all) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
    inMemory = null;
  } catch {
    inMemory = all;
  }
}

/** Did the device keep them, the last time that one changed? */
export const areKept = () => inMemory === null;

/** @returns {OwnTemplate[]}  the last one made first */
export const ownTemplates = () => readAll().filter(template => !problemOf(template)).reverse();

/** A new id, and the name itself or the first one that is free after it. @param {string} name */
export const newOwn = name => ({ id: `own-${newId()}`, name: freeName(name, new Set(ownTemplates().map(own => own.name))) });

/** Keeps a template, in the place of the one that had its id. @param {OwnTemplate} own */
export function keepOwn(own) {
  const all = readAll();
  writeAll(all.some(({ id }) => id === own.id) ? all.map(old => (old.id === own.id ? own : old)) : [...all, own]);
}

/** @param {string} id */
export const forgetOwn = id => writeAll(readAll().filter(own => own.id !== id));

const contentOf = ({ id, ...rest }) => JSON.stringify(rest);

/**
 * Adds the templates of a file. One that is there already, to the letter, is not added twice; none takes the place of another.
 * @param {OwnTemplate[]} list
 * @returns {OwnTemplate[]}  those that were added
 */
export function takeIn(list) {
  const added = [];
  for (const own of list) {
    if (ownTemplates().some(old => contentOf(old) === contentOf(own))) continue;
    const taken = { ...own, ...newOwn(own.name) };
    keepOwn(taken);
    added.push(taken);
  }
  return added;
}

/** A template or an ensemble by its id, ours or one of the user, for who places it; null when it is not there any more. */
export function templateById(id) {
  if (!isOwnId(id)) return findEnsemble(id, loadTables()) ?? findTemplate(id, loadTables());
  const own = ownTemplates().find(template => template.id === id);
  return own ? asTemplate(own) : null;
}
