/**
 * The scripts that the user chose for the mission. Each is a file of the .miz, loaded at the start of the mission in the order of the
 * list; those that lean on a library can wait until all the libraries are there. We give none, and we never change one.
 *
 * @typedef {{ name: string, loadAt: 'start' | 'afterLibraries' }} UserScript
 */
import { freeName } from '../edit.js';
import { keepScript, textOfScript } from '../scripts.js';
import { Refusal } from '../refusal.js';
import { storedEntry } from '../zip.js';
import { checkLua } from './lua-check.js';
import { nextSentenceId, removeSentence, sentencesOf, writeSentence } from './ours.js';
import { LOAD_AT, SCRIPTS } from './sentences.js';
import { RESOURCE_FOLDER, addFileKey, dropFileKey } from './texts.js';

const TRIGGER_NAME = 'Scripts';
/** The few lines that the user types on the screen are a script like the others, which loads after all of them. */
export const LINES_FILE = 'mission_lines.lua';
const RE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_ .()-]*\.lua$/; // what every system, and DCS, can name
const NOT_A_LETTER = '\ufffd'; // what stands in a text for the bytes that were not UTF-8

const warnings = new WeakMap();

function sentenceOfScripts(state, tables) {
  return sentencesOf(state, tables).find(({ recipe }) => recipe === SCRIPTS) ?? null;
}

/** The scripts of the user, in the order in which they load. @returns {UserScript[]} */
export function scriptsOf(state, tables) {
  return sentenceOfScripts(state, tables)?.values.files ?? [];
}

/** The script as a file of the .miz. Refused: BAD_LUA and LUA_LIMIT, for a text that DCS would not load. */
function entryOf(name, text) {
  const { ok, line, why, limit, closed } = checkLua(text);
  if (!ok) throw new Refusal(limit ? 'LUA_LIMIT' : 'BAD_LUA', { name, line, why, ...(limit && { limit }) });
  const entry = storedEntry(RESOURCE_FOLDER + name, new TextEncoder().encode(text));
  keepScript(entry, text);
  warnings.set(entry, warningsOf(name, text, closed));
  return entry;
}

/** Refuses a name that DCS or a system could not take, and one that is taken: BAD_NAME, NAME_TAKEN. */
function requireFreeName(state, name) {
  if (!RE_NAME.test(name)) throw new Refusal('BAD_NAME', { name });
  const used = new Set(state.files.map((entry) => entry.name.toLowerCase())),
    pathOf = (stem) => `${RESOURCE_FOLDER}${stem}.lua`.toLowerCase();
  if (!used.has(`${RESOURCE_FOLDER}${name}`.toLowerCase())) return;
  const free = freeName(name.slice(0, -'.lua'.length), { has: (stem) => used.has(pathOf(stem)) });
  throw new Refusal('NAME_TAKEN', { kind: 'file', name, free: `${free}.lua` });
}

/** The state with one more script, after those that load at the same time. */
export function addScript(ctx, { name, text, loadAt = LOAD_AT[0] }) {
  requireFreeName(ctx.state, name);
  const entry = entryOf(name, text),
    [state, key] = addFileKey(ctx.state, name),
    scripts = [...scriptsOf(ctx.state, ctx.tables), { name, loadAt }];
  return writeScripts(ctx, withFiles(state, [...state.files, entry]), scripts, { [name]: key });
}

/** The state with another text for a script of the user, or loaded at another time. Its place among those that load with it stays. */
export function changeScript(ctx, { name, text, loadAt }) {
  const old = sentenceOfScripts(ctx.state, ctx.tables),
    scripts = scriptsOf(ctx.state, ctx.tables);
  if (!scripts.some((script) => script.name === name)) throw notFound(old, name);
  const path = RESOURCE_FOLDER + name,
    entry = text === undefined ? null : entryOf(name, text);
  const state = entry
    ? withFiles(
        ctx.state,
        ctx.state.files.map((file) => (file.name === path ? entry : file)),
      )
    : ctx.state;
  return writeScripts(
    ctx,
    state,
    scripts.map((script) => (script.name === name && loadAt ? { name, loadAt } : script)),
  );
}

/** The text of a script of the user, or undefined when its file is gone. */
export function textOfUserScript(state, name) {
  const entry = state.files.find((file) => file.name === RESOURCE_FOLDER + name);
  return entry && textOfScript(entry);
}

/** The state without a script of the user. Refused: NOT_FOUND, for the files that came with the mission too. */
export function removeScript(ctx, name) {
  const old = sentenceOfScripts(ctx.state, ctx.tables),
    left = scriptsOf(ctx.state, ctx.tables).filter((script) => script.name !== name);
  if (!old || left.length === old.values.files.length) throw notFound(old, name);
  const cleared = withFiles(
    dropFileKey(ctx.state, old.made.keys[name]),
    ctx.state.files.filter((entry) => entry.name !== RESOURCE_FOLDER + name),
  );
  return left.length ? writeScripts(ctx, cleared, left) : removeSentence(ctx, cleared, old);
}

/** The state with the scripts in another order. Those that load at the start still come first. */
export function reorderScripts(ctx, names) {
  const old = sentenceOfScripts(ctx.state, ctx.tables),
    scripts = scriptsOf(ctx.state, ctx.tables);
  const next = names.map((name) => {
    const script = scripts.find((one) => one.name === name);
    if (!script) throw notFound(old, name);
    return script;
  });
  if (new Set(names).size !== scripts.length || next.length !== scripts.length)
    throw new Refusal('BAD_VALUE', { field: 'names', allowed: scripts.map(({ name }) => name) });
  return next.length ? writeScripts(ctx, ctx.state, next) : ctx.state;
}

function notFound(old, name) {
  return new Refusal('NOT_FOUND', { kind: 'file', name, close: (old?.values.files ?? []).map((script) => script.name) });
}

function writeScripts(ctx, state, scripts, newKeys = {}) {
  const old = sentenceOfScripts(ctx.state, ctx.tables),
    isLines = ({ name }) => name === LINES_FILE,
    ordered = [...scripts.filter((script) => !isLines(script)), ...scripts.filter(isLines)],
    files = LOAD_AT.flatMap((when) => ordered.filter(({ loadAt }) => loadAt === when));
  const known = { ...old?.made.keys, ...newKeys },
    keys = Object.fromEntries(files.map(({ name }) => [name, known[name]]));
  const id = old?.id ?? nextSentenceId(state, ctx.tables);
  return writeSentence(ctx, state, { id, recipe: SCRIPTS, name: TRIGGER_NAME, values: { files }, made: { keys } }, old).state;
}

function withFiles(state, files) {
  return Object.freeze({ ...state, files: Object.freeze(files) });
}

/**
 * What the user must know of a script that DCS takes: `[{ code, params }]`. NEEDS_CLOSED_LIBRARY: it calls something that a server keeps
 * closed, the disk most often. NOT_UTF8: letters were lost when the file was read. FILE_GONE: the .miz has not got it any more.
 */
export function warningsOfScript(state, { name }) {
  const entry = state.files.find((one) => one.name === RESOURCE_FOLDER + name);
  if (!entry) return [{ code: 'FILE_GONE', params: { name } }];
  if (!warnings.has(entry)) {
    const text = textOfScript(entry) ?? '';
    warnings.set(entry, warningsOf(name, text, checkLua(text).closed ?? []));
  }
  return warnings.get(entry);
}

function warningsOf(name, text, libraries) {
  return [
    ...(libraries.length
      ? [{ code: 'NEEDS_CLOSED_LIBRARY', params: { name, libraries: libraries.map((one) => one.name), line: libraries[0].line } }]
      : []),
    ...(text.includes(NOT_A_LETTER) ? [{ code: 'NOT_UTF8', params: { name } }] : []),
  ];
}
