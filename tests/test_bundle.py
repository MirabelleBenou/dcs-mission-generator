"""tools/bundle.py: the closed grammar of the modules, their order, their scopes, the same bytes every time."""
import json
import subprocess

import pytest

import bundle
from conftest import ROOT


@pytest.fixture
def project(tmp_path):
    """project(path=text, ...): a small repository; '/' in a path is written '__'."""
    def write(**files):
        for name, text in files.items():
            path = tmp_path / 'src' / (name.replace('__', '/') + '.js')
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding='utf-8')
        return tmp_path
    return write


def run(script):
    r = subprocess.run(['node', '-e', script], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout


REFUSED = {
    'default import': ("import a from './a.js';", 'unknown form of import'),
    'namespace import': ("import * as a from './a.js';", 'unknown form of import'),
    'import for its effect': ("import './a.js';", 'unknown form of import'),
    'dynamic import': ("const a = import('./a.js');", 'unknown form of import'),
    'import.meta': ('const here = import.meta.url;', 'unknown form of import'),
    'import with attributes': ("import { a } from './a.js' with { type: 'json' };", 'unknown form of import'),
    'import inside a function': ("function f() {\nimport { a } from './a.js';\n}", 'unknown form of import'),
    'import that names nothing': ("import { } from './a.js';", 'names nothing'),
    'package': ("import { a } from 'a';", 'must be relative'),
    'path without .js': ("import { a } from './a';", 'must be relative and end in .js'),
    'file that is not there': ("import { a } from './zzz.js';", 'no file src/zzz.js'),
    'file outside the repository': ("import { a } from '../../a.js';", 'no file'),
    'name that is not exported': ("import { hidden } from './a.js';", 'src/a.js does not export hidden'),
    'default export': ('export default 1;', 'unknown form of export'),
    'export list': ('const a = 1;\nexport { a };', 'unknown form of export'),
    're-export': ("export { a } from './a.js';", 'unknown form of export'),
    'export star': ("export * from './a.js';", 'unknown form of export'),
    'export let': ('export let a = 1;', 'unknown form of export'),
    'generator': ('export function* a() {}', 'unknown form of export'),
    'destructured export': ('export const { a } = {};', 'unknown form of export'),
    'two names in one export': ('export const a = [1, 2], b = 2;', 'one name per export const'),
    'top-level await': ('await 1;', 'await outside a function'),
    'string that does not end': ("const a = 'b;\n", 'does not end'),
}


@pytest.mark.parametrize('case', REFUSED)
def test_a_form_outside_the_grammar_is_refused_with_its_line(project, case):
    text, why = REFUSED[case]
    root = project(a='const hidden = 1;\nexport const a = 1;\n', main='// first line\n\n' + text)
    with pytest.raises(bundle.BundleError) as error:
        bundle.bundle(root)
    message = str(error.value)
    first = 3 + next(i for i, line in enumerate(text.split('\n')) if any(w in line for w in ('import', 'export', 'await', "'b;")))
    assert why in message and message.startswith('src/main.js:%d: ' % first), message


def test_a_cycle_is_refused_and_shown(project):
    root = project(main="import { a } from './a.js';", a="import { b } from './b.js';\nexport const a = 1;",
                   b="import { a } from './a.js';\nexport const b = 1;")
    with pytest.raises(bundle.BundleError, match=r'src/b.js:1: import cycle: src/a.js -> src/b.js -> src/a.js'):
        bundle.bundle(root)


def test_words_in_strings_comments_and_regular_expressions_are_not_code(project):
    root = project(main=r'''
// import x from 'y'
/* export default 1 */
const text = 'import y', other = "it's export", re = /['"`/]import{/g, ratio = 4 / 2 / 1;
const inner = `export ${[1, 2].map(n => `await ${{ n }.n}`).join('}')} import`;
let i = 1; i++ / 2;
console.log(text, other, re.source, ratio, inner);
''')
    assert run(bundle.bundle(root)) == 'import y it\'s export [\'"`/]import{ 2 export await 1}await 2 import\n'


def test_a_module_runs_once_after_what_it_imports_and_keeps_its_names_to_itself(project):
    root = project(
        main="import {\n  value as fromA, // renamed\n  twice,\n} from './a.js';\nimport { value } from './deep/b.js';\n"
             "const log = 'main';\nconsole.log(log, fromA, value, twice(2));",
        a="import { value as inner } from './deep/b.js'\nconsole.log('a');\nconst log = 1;\nexport const value = inner + log;\n"
          "export function twice(n) { return 2 * n; }",
        deep__b="import { base } from '../c.js';\nconsole.log('b');\nexport const value = base; // no line after this one",
        c="console.log('c');\nexport const base = 10;\nexport class Unused {}\nexport async function later() { await 1; }")
    assert run(bundle.bundle(root)) == 'c\nb\na\nmain 11 10 4\n'


def test_nothing_leaks_and_the_code_is_strict(project):
    root = project(main="const mine = 1;\nexport const seen = (function () { return this; })();\n"
                        "if (seen !== undefined) throw new Error('not strict');")
    assert run(bundle.bundle(root) + 'console.log(typeof mine, typeof seen, typeof $src_main);') == 'undefined undefined undefined\n'


def test_the_script_cannot_close_its_element(project):
    root = project(main="console.log('</script><!-- </SCRIPT>');")
    script = bundle.bundle(root)
    assert '</script' not in script.lower() and '<!--' not in script
    assert run(script) == '</script><!-- </SCRIPT>\n'


def test_the_json_tables_are_embedded_by_their_path(tmp_path):
    tables = {'data/tables/a.json': {'__proto__': 1, 'text': '</script> \u2028 "é"', 'n': [1e-05, 0.1, 12345678901]},
              'src/i18n/fr.json': {'k': 'v'}, 'data/terrain/index.json': {}, 'data/terrain/other.json': {'left': 'out'}}
    for path, value in tables.items():
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / path).write_text(json.dumps(value), encoding='utf-8')
    script = bundle.embedded_data(tmp_path)
    assert '</script' not in script
    seen = json.loads(run(script + 'console.log(JSON.stringify(MG_DATA));'))
    del tables['data/terrain/other.json']
    assert seen == tables and list(seen) == sorted(tables)


def test_a_json_key_written_twice_is_refused(tmp_path):
    path = tmp_path / 'src' / 'i18n' / 'fr.json'
    path.parent.mkdir(parents=True)
    path.write_text('{"a": "1", "b": "2", "a": "3"}', encoding='utf-8')
    with pytest.raises(bundle.BundleError, match='key written twice: a'):
        bundle.embedded_data(tmp_path)


def test_the_page_bundles_to_the_same_bytes_every_time():
    assert bundle.bundle(ROOT) == bundle.bundle(ROOT)
    assert bundle.embedded_data(ROOT) == bundle.embedded_data(ROOT)
