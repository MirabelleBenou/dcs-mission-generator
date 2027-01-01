#!/usr/bin/env python3
"""Build Mission Generator: the map is the Route Planner of DCS Mission Plan (its "mission-map" profile), the rest is src/.

    python3 -B build_mission_generator.py --mp <clone of dcs-mission-plan>                     writes dist/dcs_mission_generator.html
    python3 -B build_mission_generator.py --mp <clone of dcs-mission-plan> --check             writes nothing: compares with dist/
    python3 -B build_mission_generator.py --mp <clone of dcs-mission-plan> --offline <folder>  writes there one
             dcs_mission_generator_offline_<theatre>.html a theatre: the same page, with this terrain inside

The clone must be at the commit pinned in mission_plan_base.json, and unmodified. Whatever goes wrong, nothing is written and the
exit code is not zero. The code of the Route Planner is never copied here: it enters the page through the build of the clone, then
RETOUCHES, and nothing else, changes it.
Standard library only.
"""
import argparse
import base64
import hashlib
import json
import re
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE / 'tools')]
from version_block import DEV_BUILD, IN_DCS, SUITE_VERSION  # noqa: E402
import bundle  # noqa: E402

DIST = HERE / 'dist' / 'dcs_mission_generator.html'
OFFLINE_NAME = 'dcs_mission_generator_offline_%s.html'
TERRAIN = HERE / 'data' / 'terrain'
BASE = HERE / 'mission_plan_base.json'
BRAND = HERE / 'assets' / 'brand'
TITLE = 'Mission Generator'
# The two Archives themes name fonts that Mission Plan keeps in its own page, not in the Route Planner: (family, weight, asset of the
# clone). Latin subsets, with every accent and mark of French; their licences are in assets/fonts/.
ARCHIVES_FONTS = [('Courier Prime', 400, 'COURIER_PRIME_400'), ('Courier Prime', 700, 'COURIER_PRIME_700'),
                  ('Big Shoulders Stencil Display', 800, 'BIG_SHOULDERS_STENCIL_800')]
# The front views of the aircraft, where their stations are, and what their author asks: they are not under the licence of this repository.
VIEWS = Path('data') / 'views'
VIEWS_LICENCE = HERE / 'assets' / 'views' / 'LICENSE.md'
VIEWS_DRAWINGS = HERE / 'assets' / 'views' / 'drawings.json'     # the drawings, packed once by tools/pack_views.py
DEV_MARK = 'data-dev-build'      # only in a build between two releases: the release action refuses a page that carries it
# the only modules that may use a name of the Route Planner
MAP_MODULES = ('src/ui/rp.js', 'src/ui/rp_ground.js', 'src/ui/rp_lines.js', 'src/ui/rp_lists.js')

# Every change made to the Route Planner: (name, reason, text of the page, text that replaces it). Each text must be there exactly once.
RETOUCHES = [
    ('storage prefix', 'the settings kept on the device must not mix with those of Mission Map, which uses the same profile',
     "const PFX = 'mm.'", "const PFX = 'mg.'"),
    ('symbol style on the map', 'the profile draws NATO symbols only; here the user chooses between them and silhouettes',
     "return DISP.symSet === 'sil' && !rpProfileMM();", "return DISP.symSet === 'sil';"),
    ('symbol style in the menu', 'the choice that the retouch above obeys must be in the Display menu',
     "if (r.k === 'sym' && !rpProfileMM()) ul.appendChild(mkSymSet());", "if (r.k === 'sym') ul.appendChild(mkSymSet());"),
]


def die(message):
    raise SystemExit('[ERROR] ' + message)


# ---------------------------------------------------------------- the clone of Mission Plan

def git(clone, *args):
    try:
        r = subprocess.run(['git', '-C', str(clone), *args], capture_output=True, text=True)
    except OSError as e:
        die('git is needed to read the clone (%s)' % e)
    return r.stdout.strip() if r.returncode == 0 else None


def check_clone(clone):
    """The clone must be at the pinned commit, with no change of its own."""
    try:
        base = json.loads(BASE.read_text(encoding='utf-8'))
        tag, commit = base['tag'], base['commit']
    except (OSError, ValueError, KeyError) as e:
        die('%s unreadable (%s)' % (BASE.name, e))
    if not (clone / 'build_route_planner.py').is_file():
        die('%s is not a clone of dcs-mission-plan (build_route_planner.py is missing)' % clone)
    head = git(clone, 'rev-parse', 'HEAD')
    if head != commit:
        die('the clone %s is at %s, not at %s (%s): nothing written' % (clone, head or '?', commit, tag))
    if git(clone, 'status', '--porcelain') != '':
        die('the clone %s has changes of its own: nothing written' % clone)


# ---------------------------------------------------------------- what is added to the page

def version():
    return 'MG-V%s+%d' % (SUITE_VERSION, DEV_BUILD) if DEV_BUILD else 'MG-V%s' % SUITE_VERSION


def data_url(name):
    try:
        raw = (BRAND / name).read_bytes()
    except OSError as e:
        die('assets/brand/%s unreadable (%s)' % (name, e))
    return 'data:image/svg+xml;base64,' + base64.b64encode(raw).decode('ascii')


def build_constants():
    """What the page knows of its own build: globalThis.MG_BUILD, read by src/main.js."""
    if type(DEV_BUILD) is not int or DEV_BUILD < 0:
        die('DEV_BUILD of version_block.py must be an integer >= 0 (%r)' % (DEV_BUILD,))
    if IN_DCS not in ('no', 'opened', 'flown'):
        die("IN_DCS of version_block.py must be 'no', 'opened' or 'flown' (%r)" % (IN_DCS,))
    facts = {'version': version(), 'devMark': DEV_MARK if DEV_BUILD else '', 'inDcs': IN_DCS,
             'pictogram': data_url('pictogramme.svg'), 'insignia': data_url('insigne-mission-generator.svg')}
    return 'globalThis.MG_BUILD = Object.freeze(%s);\n' % json.dumps(facts, indent=1)


def unpack(packed):
    """The bytes of a drawing of VIEWS_DRAWINGS, None if it is damaged."""
    try:
        return zlib.decompress(base64.b64decode(packed, validate=True))
    except (zlib.error, ValueError, TypeError):
        return None


def packed_drawings(folder, names):
    """The drawings of VIEWS_DRAWINGS, which must be those of the clone to the byte: nothing is packed here, so that every machine builds
    the same page."""
    try:
        drawings = json.loads(VIEWS_DRAWINGS.read_text(encoding='utf-8'))
        wrong = sorted(set(names) ^ set(drawings))
        wrong += [name for name in names if name in drawings and unpack(drawings[name]) != (folder / name).read_bytes()]
    except (OSError, ValueError, TypeError) as e:
        die('the front views cannot be compared with assets/views/drawings.json (%r): run tools/pack_views.py' % e)
    if wrong:
        die('assets/views/drawings.json is not the front views of the clone (%s): run tools/pack_views.py' % ', '.join(wrong))
    return {name: drawings[name] for name in names}


def views_data(clone):
    """The front views, as they are in Mission Plan: globalThis.MG_VIEWS, read by src/ui/panels/equipment/views.js. Each drawing is packed
    alone (zlib, base64, see packed_drawings), since the page shows one at a time; `types` says which one a type has, and where its stations
    are on it."""
    folder = clone / VIEWS
    try:
        licence = (folder / 'LICENSE.md').read_bytes()
        types = json.loads((folder / 'stations.json').read_text(encoding='utf-8'))
        names = sorted({Path(view['svg']).name for view in types.values()})
        kept = {type_: {'drawing': Path(view['svg']).name, 'size': view['viewBox'],
                        'stations': {station: [at['x'], at['y']] for station, at in view['stations'].items()}}
                for type_, view in types.items()}
    except (OSError, ValueError, KeyError, TypeError) as e:
        die('the front views of the clone are unreadable (%r)' % e)
    if licence != VIEWS_LICENCE.read_bytes():
        die('data/views/LICENSE.md of the clone is no longer assets/views/LICENSE.md: read what the author of the drawings asks')
    drawings = packed_drawings(folder, names)
    facts = {'licence': licence.decode('utf-8').strip(), 'types': kept, 'drawings': drawings}
    return 'globalThis.MG_VIEWS = JSON.parse(%s);\n' % json.dumps(json.dumps(facts, separators=(',', ':'))).replace('</', '<\\/')


def write_inputs(folder, clone):
    """The scripts to add, in order, written in folder: the constants and the tables first, then the modules."""
    try:
        texts = [('mg_build.js', build_constants()), ('mg_data.js', bundle.embedded_data(HERE)), ('mg_views.js', views_data(clone)),
                 ('mg_main.js', bundle.bundle(HERE))]
    except bundle.BundleError as e:
        die(str(e))
    for name, text in texts:
        (folder / name).write_text(text, encoding='utf-8', newline='\n')
    return [folder / name for name, _text in texts]


def fonts_css(clone):
    """The fonts of the Archives themes, as they are in Mission Plan."""
    try:
        assets = json.loads((clone / 'assets.json').read_text(encoding='utf-8'))
        fonts = [(family, weight, assets[asset]) for family, weight, asset in ARCHIVES_FONTS]
    except (OSError, ValueError, KeyError) as e:
        die('a font of the Archives themes is not in assets.json of the clone (%s)' % e)
    return ''.join("@font-face { font-family: '%s'; font-weight: %d; font-display: swap; "
                   "src: url('data:font/woff2;base64,%s') format('woff2'); }\n" % font for font in fonts)


# ---------------------------------------------------------------- the names of the Route Planner

RE_TOP_FUNCTION = r'(?m)^(?:async\s+)?function\s+(%s)\s*\('
RE_TOP_VARIABLE = r'(?m)^(?:let|const|var)\s+(%s)\b'


def used_names(module, source):
    """What one of them uses: the names of its global comment, the members of RPMM, the other words that are not its own."""
    declared = re.search(r'/\*\s*global\s+([\w$,\s]+?)\s*\*/', source)
    if not declared:
        die('%s has no /* global ... */ comment that lists the names of the Route Planner it uses' % module)
    names = set(re.split(r'[\s,]+', declared.group(1)))
    code = bundle.mask(module, source)
    members = set(re.findall(r'(?<![\w$.])RPMM\.([\w$]+)', code))
    words = set(re.findall(r'(?<![\w$.])[A-Za-z_$][\w$]*(?!\s*:)', code))
    own = set(re.findall(r'\b(?:const|let|function|class)\s+([\w$]+)', code))
    imported = set(re.findall(r'[\w$]+', ' '.join(re.findall(r'\bimport\s*\{([^{}]*)\}', code))))
    return names, members, words - own - imported


def verify_names(page, module, source):
    """Every name that this module uses must exist in the page, and be in its comment if it is one of the Route Planner."""
    names, members, words = used_names(module, source)
    found = set(re.findall(RE_TOP_FUNCTION % bundle.IDENT, page)) | set(re.findall(RE_TOP_VARIABLE % bundle.IDENT, page))
    if re.search(r'window\.RPMM\s*=', page):
        found.add('RPMM')
    if re.search(r'Leaflet \d+\.\d+', page):
        found.add('L')
    interface = re.search(r'window\.RPMM\s*=\s*Object\.freeze\(\{(.*?)\n  \}\);', page, re.S)
    offered = set(re.findall(r'[A-Za-z_$][\w$]*', interface.group(1))) if interface else set()
    missing = sorted(names - found) + ['RPMM.' + m for m in sorted(members - offered)]
    if missing:
        die('the Route Planner of the clone no longer has what %s uses: %s' % (module, ', '.join(missing)))
    undeclared = sorted((words & found) - names)
    if undeclared:
        die('%s uses names of the Route Planner that its /* global */ comment does not list: %s' % (module, ', '.join(undeclared)))


# ---------------------------------------------------------------- the page

def retouch(page):
    for name, _reason, old, new in RETOUCHES:
        n = page.count(old)
        if n != 1:
            die('retouch "%s": its text is %d times in the Route Planner, not once' % (name, n))
        page = page.replace(old, new)
    return page


def build_page(clone, folder):
    """The bytes of the page, built in the temporary folder."""
    out = folder / 'page.html'
    command = [sys.executable, '-B', str(clone / 'build_route_planner.py'), '--profile', 'mission-map', '--out', str(out), '--title', TITLE]
    (folder / 'fonts.css').write_text(fonts_css(clone), encoding='utf-8', newline='\n')
    for sheet in [folder / 'fonts.css', HERE / 'src' / 'page.css', *sorted((HERE / 'src' / 'css').glob('*.css'))]:
        command += ['--add-css', str(sheet)]
    for script in write_inputs(folder, clone):
        command += ['--add-js', str(script)]
    r = subprocess.run(command, capture_output=True, text=True, cwd=str(folder))
    if r.returncode != 0:
        die('the build of the Route Planner failed:\n' + (r.stdout + r.stderr).strip())
    page = out.read_bytes().decode('utf-8')
    route_planner = page[:page.rindex('<script data-profile-add="js">')]
    for module in MAP_MODULES:
        verify_names(route_planner, module, (HERE / module).read_text(encoding='utf-8'))
    page = retouch(page)
    if (DEV_MARK in page) != (DEV_BUILD > 0):
        die('%s must be in the page when DEV_BUILD is not 0, and only then' % DEV_MARK)
    return page.encode('utf-8')


def with_terrain(page, theatre):
    """The same page with the terrain of a theatre inside, as text that the browser leaves alone; src/ui/embedded.js reads it."""
    entry = bundle.read_json(TERRAIN / 'index.json')[theatre]
    try:
        raw = (TERRAIN / entry['file']).read_bytes()
    except OSError as e:
        die('data/terrain/%s unreadable (%s)' % (entry['file'], e))
    if hashlib.sha256(raw).hexdigest() != entry['sha256']:
        die('data/terrain/%s is not the file that index.json describes (%s)' % (entry['file'], theatre))
    element = b'<script type="text/plain" data-file="%s">%s</script>\n' % (entry['file'].encode(), base64.b64encode(raw))
    end = b'</body>\n</html>\n'
    if not page.endswith(end):
        die('the end of the page is not where the terrain goes')
    return page[:-len(end)] + element + end


def offline_pages(page):
    """One page a theatre, by file name: each is as heavy as its terrain."""
    return {OFFLINE_NAME % theatre.lower(): with_terrain(page, theatre) for theatre in sorted(bundle.read_json(TERRAIN / 'index.json'))}


def write_page(path, data):
    """The file is the old page or the new one, never a half."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_suffix('.part')
    try:
        part.write_bytes(data)
        part.replace(path)
    finally:
        part.unlink(missing_ok=True)


def check_dist(data):
    if not DIST.is_file():
        die('dist/%s is missing' % DIST.name)
    if DIST.read_bytes() != data:
        die('dist/%s is not what this source builds: run build_mission_generator.py and commit it' % DIST.name)


def main(argv=None):
    parser = argparse.ArgumentParser(description='Build dist/%s from src/ and a clone of dcs-mission-plan.' % DIST.name)
    parser.add_argument('--mp', required=True, help='a clone of dcs-mission-plan, at the commit of mission_plan_base.json')
    way = parser.add_mutually_exclusive_group()
    way.add_argument('--check', action='store_true', help='write nothing: compare with dist/ (exit code 1 if it differs)')
    way.add_argument('--offline', metavar='FOLDER',
                     help='write %s in this folder, one a theatre, and leave dist/ alone' % (OFFLINE_NAME % '<theatre>'))
    options = parser.parse_args(argv)
    clone = Path(options.mp).resolve()
    check_clone(clone)
    offline = Path(options.offline).resolve() if options.offline else None
    if offline and offline.is_relative_to(HERE):
        die('--offline writes outside the repository: these files are never committed')
    with tempfile.TemporaryDirectory(prefix='mg_build_') as folder:
        data = build_page(clone, Path(folder))
    if offline:
        for name, carried in offline_pages(data).items():
            write_page(offline / name, carried)
            print('[OK] %s - %d bytes - %s' % (offline / name, len(carried), version()))
        return
    if options.check:
        check_dist(data)
    else:
        write_page(DIST, data)
    print('[OK] dist/%s%s - %d bytes - %s' % (DIST.name, ' is up to date' if options.check else '', len(data), version()))


if __name__ == '__main__':
    main()
