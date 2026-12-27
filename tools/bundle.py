#!/usr/bin/env python3
"""Turn the ES modules of src/ into one plain script, for a page that is a single file opened from the disk.

    python3 -B tools/bundle.py          prints the script of src/main.js (a check of the modules that needs no clone of Mission Plan)

The grammar is closed (ARCHITECTURE.md, section 2): anything else stops the build with the file and the line.
Each module becomes a function that returns its exports, so that a name of one module never meets a name of another; the functions run
in the order of the imports. An export is a function, a class or a const, so its value never changes: a copy is as good as a live binding.
Same sources, same bytes. Standard library only.
"""
import json
import posixpath
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENTRY = 'src/main.js'
DATA_PATTERNS = ('data/tables/*.json', 'data/terrain/index.json', 'src/i18n/*.json', 'src/export/*.json')

IDENT = r'[A-Za-z_$][\w$]*'
RE_IMPORT = re.compile(r'import\s*\{([^{}]*)\}\s*from\s*([\'"])( *)\2[ \t]*;?(?=\s*?(?:\n|$))')
RE_NAME = re.compile(r'(%s)(?:\s+as\s+(%s))?$' % (IDENT, IDENT))
RE_EXPORT = re.compile(r'export\s+(?:(?:async\s+)?function|class|(const))\s+(%s)' % IDENT)
RE_KEYWORD = re.compile(r'(?<![\w$.])(import|export|await)(?![\w$])')
# after one of these words, a slash starts a regular expression, not a division
BEFORE_REGEX = {'return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'do', 'else', 'instanceof', 'yield', 'await'}


class BundleError(Exception):
    """The message starts with <file>:<line>."""


def fail(path, text, pos, why):
    raise BundleError('%s:%d: %s' % (path, text.count('\n', 0, pos) + 1, why))


# ---------------------------------------------------------------- what is code, and what is a string, a comment or a regular expression

def end_of_quoted(path, text, i):
    """The position after the string or the regular expression that starts at i. A slash inside [...] does not end a regular expression."""
    quote, in_class, j = text[i], False, i + 1
    while j < len(text) and text[j] != '\n':
        c = text[j]
        if c == '\\':
            j += 2
            continue
        if c == quote and not in_class:
            return j + 1
        if quote == '/':
            in_class = c == '[' or (in_class and c != ']')
        j += 1
    fail(path, text, i, 'a string or a regular expression does not end on its line')


def starts_regex(before):
    """Does a slash after this code start a regular expression? It does where a value is expected."""
    if not before or (before[-1] in '([{,;=:?!&|^~+-*%<>' and before[-2:] not in ('++', '--')):
        return True
    word = re.search(r'(?<![\w$.])[A-Za-z]+$', before)
    return bool(word) and word.group() in BEFORE_REGEX


def mask(path, text):
    """The text with every string, comment and regular expression turned into spaces: same length, same lines. The quotes stay."""
    code, i, n = [], 0, len(text)
    last = -1                           # where the last character of code is, spaces and comments apart
    templates = []                      # for each ${ that is open, the number of { opened since

    def blank(j):
        code.extend(c if c == '\n' else ' ' for c in text[len(code):j])

    def template(j):
        """From inside a template text, up to its end or to the next ${."""
        while j < n:
            if text[j] == '\\':
                j += 2
            elif text[j] == '`':
                blank(j)
                code.append('`')
                return j + 1
            elif text.startswith('${', j):
                blank(j)
                code.extend('${')
                templates.append(0)
                return j + 2
            else:
                j += 1
        fail(path, text, i, 'a template text does not end')

    while i < n:
        c = text[i]
        if text.startswith('//', i):
            end = text.find('\n', i)
            i = n if end < 0 else end
            blank(i)
        elif text.startswith('/*', i):
            end = text.find('*/', i)
            if end < 0:
                fail(path, text, i, 'a comment does not end')
            i = end + 2
            blank(i)
        elif c in '\'"' or (c == '/' and starts_regex(''.join(code[max(0, last - 20):last + 1]))):
            end = end_of_quoted(path, text, i)
            code.append(c)
            blank(end - 1)
            code.append(c)
            i, last = end, end - 1
        elif c == '`':
            code.append(c)
            i = template(i + 1)
            last = i - 1
        elif c == '}' and templates and templates[-1] == 0:
            templates.pop()
            code.append(c)
            i = template(i + 1)
            last = i - 1
        else:
            if templates and c in '{}':
                templates[-1] += 1 if c == '{' else -1
            if not c.isspace():
                last = i
            code.append(c)
            i += 1
    return ''.join(code)


def depths(code):
    """For each position, how many brackets are open before it."""
    out, d = [], 0
    for c in code:
        if c in ')]}':
            d -= 1
        out.append(d)
        if c in '([{':
            d += 1
    return out


# ---------------------------------------------------------------- one module

class Module:
    """path, imports [(path, [(name, local name)], position)], exports [name], body (the text without import and export)."""

    def __init__(self, root, path):
        self.path, self.imports, self.exports = path, [], []
        with open(root / path, encoding='utf-8', newline='') as f:
            self.text = f.read().replace('\r\n', '\n')
        self.code = mask(path, self.text)
        self.depth = depths(self.code)
        cuts = []
        for m in RE_KEYWORD.finditer(self.code):
            word, pos = m.group(1), m.start()
            if word == 'await':
                if self.depth[pos] == 0:
                    self.fail(pos, 'await outside a function')
            else:
                cuts.append(self.read_import(root, pos) if word == 'import' else self.read_export(pos))
        self.body = self.without(cuts)

    def fail(self, pos, why):
        fail(self.path, self.text, pos, why)

    def starts_statement(self, pos):
        return self.depth[pos] == 0 and not self.code[self.code.rfind('\n', 0, pos) + 1:pos].strip()

    def read_import(self, root, pos):
        m = RE_IMPORT.match(self.code, pos)
        if not m or not self.starts_statement(pos):
            self.fail(pos, "unknown form of import: only import { a, b as c } from './x.js'")
        names = []
        for item in m.group(1).split(','):
            if not item.strip():
                continue
            name = RE_NAME.match(item.strip())
            if not name:
                self.fail(pos, 'unknown form of import: %s' % ' '.join(item.split()))
            names.append((name.group(1), name.group(2) or name.group(1)))
        if not names:
            self.fail(pos, 'an import that names nothing')
        spec = self.text[m.start(3):m.end(3)]
        if not re.match(r'\.\.?/', spec) or not spec.endswith('.js'):
            self.fail(pos, 'import from %r: the path must be relative and end in .js' % spec)
        target = posixpath.normpath(posixpath.join(posixpath.dirname(self.path), spec))
        if target.startswith('..') or not (root / target).is_file():
            self.fail(pos, 'import from %r: no file %s' % (spec, target))
        self.imports.append((target, names, pos))
        return m.start(), m.end(), re.sub(r'[^\n]', '', self.text[m.start():m.end()])

    def read_export(self, pos):
        m = RE_EXPORT.match(self.code, pos)
        if not m or not self.starts_statement(pos):
            self.fail(pos, 'unknown form of export: only export function, export async function, export class, export const')
        if m.group(1):
            self.check_const(m.end())
        self.exports.append(m.group(2))
        return pos, re.compile(r'export[ \t]*').match(self.code, pos).end(), ''

    def check_const(self, end):
        """One name per export const: a second one would be lost."""
        if not re.match(r'\s*=(?![=>])', self.code[end:end + 200]):
            self.fail(end, 'unknown form of export const: only export const name = value')
        for i in range(end, len(self.code)):
            if self.depth[i] == 0 and self.code[i] == ';':
                return
            if self.depth[i] == 0 and self.code[i] == ',':
                self.fail(i, 'one name per export const')

    def without(self, cuts):
        out, at = [], 0
        for start, end, instead in cuts:
            out += [self.text[at:start], instead]
            at = end
        return ''.join(out + [self.text[at:]])


# ---------------------------------------------------------------- all of them

def in_order(root, entry):
    """The modules that the entry needs, each after the ones it imports."""
    done, open_, order = {}, [], []

    def visit(path):
        module = Module(root, path)
        open_.append(path)
        for target, names, pos in module.imports:
            if target in open_:
                module.fail(pos, 'import cycle: %s' % ' -> '.join(open_[open_.index(target):] + [target]))
            if target not in done:
                visit(target)
            for name, _local in names:
                if name not in done[target].exports:
                    module.fail(pos, '%s does not export %s' % (target, name))
        open_.pop()
        done[path] = module
        order.append(module)

    visit(entry)
    return order


def scope_name(path):
    return '$' + re.sub(r'\W', '_', path[:-len('.js')])


def for_html(script):
    """The same script, safe inside a <script> element. Both sequences are in a string or a comment, where the backslash changes nothing."""
    return re.sub(r'<(?=/script|!--)', lambda _m: '<\\', script, flags=re.I)


def bundle(root=ROOT, entry=ENTRY):
    """The script of the entry module and of everything it imports."""
    root, out, seen = Path(root), ["(() => {\n'use strict';\n"], {}
    for module in in_order(root, entry):
        scope = scope_name(module.path)
        if scope in seen:
            raise BundleError('%s:1: its name in the script is also that of %s' % (module.path, seen[scope]))
        seen[scope] = module.path
        out.append('\n/* %s */\nconst %s = (() => {\n' % (module.path, scope))
        for target, names, _pos in module.imports:
            wanted = ', '.join(name if name == local else '%s: %s' % (name, local) for name, local in names)
            out.append('const { %s } = %s;\n' % (wanted, scope_name(target)))
        out.append(module.body.strip('\n') + '\n')
        out.append('return { %s };\n})();\n' % ', '.join(module.exports))
    out.append('})();\n')
    return for_html(''.join(out))


# ---------------------------------------------------------------- the JSON files

def read_json(path):
    """The value of a JSON file. A key written twice is an error: JSON would keep the last one without a word."""
    def pairs(items):
        keys = [k for k, _v in items]
        twice = sorted({k for k in keys if keys.count(k) > 1}) if len(set(keys)) < len(keys) else []
        if twice:
            raise ValueError('key written twice: %s' % ', '.join(twice))
        return dict(items)

    def constant(name):
        raise ValueError('%s is not JSON' % name)
    try:
        return json.loads(Path(path).read_text(encoding='utf-8'), object_pairs_hook=pairs, parse_constant=constant)
    except ValueError as e:
        raise BundleError('%s: %s' % (path, e))


def embedded_data(root=ROOT):
    """globalThis.MG_DATA: the JSON tables, by their path from the root of the repository (JSON.parse beats a literal on a long table)."""
    root = Path(root)
    lines = []
    for path in sorted({p for pattern in DATA_PATTERNS for p in root.glob(pattern)}):
        text = json.dumps(read_json(path), ensure_ascii=False, separators=(',', ':'))
        lines.append('  %s: JSON.parse(%s)' % (json.dumps(path.relative_to(root).as_posix()), json.dumps(text, ensure_ascii=False)))
    return for_html('globalThis.MG_DATA = Object.freeze({\n%s\n});\n' % ',\n'.join(lines))


if __name__ == '__main__':
    try:
        sys.stdout.write(bundle())
    except BundleError as error:
        raise SystemExit('[ERROR] %s' % error)
