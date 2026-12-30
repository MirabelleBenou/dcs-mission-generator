"""build_mission_generator.py: the pinned clone, the same bytes twice, --check, --offline, the retouches, the names of the Route Planner."""
import base64
import hashlib
import json
import re
import shutil
import subprocess
import zlib

import pytest

from common import ROOT
import build_mission_generator as builder

PAGE = 'dist/dcs_mission_generator.html'


def git(folder, *args):
    r = subprocess.run(['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', *args], cwd=folder, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()


@pytest.fixture(scope='module')
def route_planner(mission_plan, tmp_path_factory):
    """The page of the Route Planner before the retouches."""
    out = tmp_path_factory.mktemp('rp') / 'page.html'
    command = ['python3', '-B', str(mission_plan / 'build_route_planner.py'), '--profile', 'mission-map', '--out', str(out)]
    subprocess.run(command, check=True, capture_output=True)
    return out.read_text(encoding='utf-8')


def test_two_builds_give_the_same_bytes_and_check_sees_a_difference(sources, run_build):
    pages = []
    for _ in range(2):
        r = run_build(sources)
        assert r.returncode == 0, r.stderr
        pages.append((sources / PAGE).read_bytes())
    assert pages[0] == pages[1]
    assert run_build(sources, '--check').returncode == 0
    (sources / PAGE).write_bytes(pages[0] + b' ')
    r = run_build(sources, '--check')
    assert r.returncode == 1 and 'not what this source builds' in r.stderr
    (sources / PAGE).unlink()
    r = run_build(sources, '--check')
    assert r.returncode == 1 and 'is missing' in r.stderr


def test_the_clone_must_be_the_pinned_one_and_clean(sources, run_build, tmp_path):
    clone = tmp_path / 'clone'
    git(tmp_path, 'init', '-q', str(clone))
    r = run_build(sources, clone=clone)
    assert r.returncode == 1 and 'not a clone' in r.stderr
    (clone / 'build_route_planner.py').write_text('raise SystemExit("this build ran")')
    fonts = {asset: 'AAAA' for _family, _weight, asset in builder.ARCHIVES_FONTS}
    (clone / 'assets.json').write_text(json.dumps(fonts))
    views = clone / 'data' / 'views'
    views.mkdir(parents=True)
    (views / 'stations.json').write_text('{}')
    shutil.copy(builder.VIEWS_LICENCE, views)
    (sources / 'assets' / 'views' / 'drawings.json').write_text('{}')                # this clone has no drawing
    git(clone, 'add', 'build_route_planner.py', 'assets.json', 'data')
    git(clone, 'commit', '-q', '-m', 'one')
    base = sources / 'mission_plan_base.json'
    base.write_text(json.dumps(json.loads(base.read_text()) | {'commit': git(clone, 'rev-parse', 'HEAD')}))
    assert 'this build ran' in run_build(sources, clone=clone).stderr
    (clone / 'stray.txt').write_text('x')
    r = run_build(sources, clone=clone)
    assert r.returncode == 1 and 'changes of its own' in r.stderr
    git(clone, 'add', 'stray.txt')
    git(clone, 'commit', '-q', '-m', 'two')
    r = run_build(sources, clone=clone)
    assert r.returncode == 1 and 'not at' in r.stderr and not (sources / PAGE).exists()


def test_a_font_gone_from_mission_plan_stops_the_build(tmp_path):
    (tmp_path / 'assets.json').write_text(json.dumps({'COURIER_PRIME_400': 'AAAA'}))
    with pytest.raises(SystemExit, match='COURIER_PRIME_700'):
        builder.fonts_css(tmp_path)


def test_the_front_views_are_those_of_mission_plan_with_what_their_author_asks(mission_plan, tmp_path):
    views = json.loads(json.loads(re.fullmatch(r'globalThis\.MG_VIEWS = JSON\.parse\((.*)\);\n', builder.views_data(mission_plan))[1]))
    folder = mission_plan / 'data' / 'views'
    assert set(views['drawings']) == {path.name for path in folder.glob('*.svg')} == {view['drawing'] for view in views['types'].values()}
    for name, packed in views['drawings'].items():
        assert zlib.decompress(base64.b64decode(packed)) == (folder / name).read_bytes(), name
    assert 'Goldwolf' in views['licence']
    shutil.copytree(folder, tmp_path / 'data' / 'views')
    (tmp_path / 'data' / 'views' / 'LICENSE.md').write_text('Ask first.')
    with pytest.raises(SystemExit, match='LICENSE.md'):
        builder.views_data(tmp_path)


def test_another_compression_does_not_change_the_page(mission_plan, tmp_path, monkeypatch):
    def page(name):
        (tmp_path / name).mkdir()
        return builder.build_page(mission_plan, tmp_path / name)
    first, compress = page('one'), zlib.compress
    monkeypatch.setattr(zlib, 'compress', lambda data, *_level: compress(data, 1))
    assert page('two') == first


def test_a_drawing_that_is_not_that_of_mission_plan_stops_the_build(mission_plan, tmp_path, monkeypatch):
    good = json.loads(builder.VIEWS_DRAWINGS.read_text(encoding='utf-8'))
    name, other = sorted(good)[:2]
    changed = tmp_path / 'drawings.json'
    monkeypatch.setattr(builder, 'VIEWS_DRAWINGS', changed)
    for drawings in (good | {name: good[other]}, good | {name: 'AAAA'}, {k: v for k, v in good.items() if k != name},
                     good | {'gone.svg': good[name]}):
        changed.write_text(json.dumps(drawings))
        with pytest.raises(SystemExit, match=r'\((%s|gone\.svg)\): run tools/pack_views\.py' % re.escape(name)):
            builder.views_data(mission_plan)


def test_an_offline_page_is_the_same_page_with_the_terrain_of_its_theatre(sources, run_build, tmp_path):
    raw, folder = bytes(range(256)) * 5, sources / 'data' / 'terrain'
    entry = {'file': 'Here-0.mgt', 'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()}
    (folder / 'index.json').write_text(json.dumps({'Here': entry}))
    r = run_build(sources, '--offline', str(tmp_path / 'out'))
    assert r.returncode == 1 and 'Here-0.mgt unreadable' in r.stderr
    (folder / 'Here-0.mgt').write_bytes(raw[:-1])
    r = run_build(sources, '--offline', str(tmp_path / 'out'))
    assert r.returncode == 1 and 'is not the file that index.json describes' in r.stderr and not (tmp_path / 'out').exists()
    (folder / 'Here-0.mgt').write_bytes(raw)
    r = run_build(sources, '--offline', str(sources / 'dist'))
    assert r.returncode == 1 and 'outside the repository' in r.stderr
    assert run_build(sources, '--offline', str(tmp_path / 'out')).returncode == 0
    assert not (sources / PAGE).exists()                                            # dist/ is left alone
    assert run_build(sources).returncode == 0
    assert [f.name for f in (tmp_path / 'out').iterdir()] == ['dcs_mission_generator_offline_here.html']
    offline = (tmp_path / 'out' / 'dcs_mission_generator_offline_here.html').read_text(encoding='utf-8')
    element = '<script type="text/plain" data-file="Here-0.mgt">%s</script>\n' % base64.b64encode(raw).decode()
    assert offline.count(element) == 1 and offline.replace(element, '') == (sources / PAGE).read_text(encoding='utf-8')


def test_a_module_that_cannot_be_bundled_stops_the_build(sources, run_build):
    main = sources / 'src' / 'main.js'
    main.write_text(main.read_text(encoding='utf-8') + '\nexport default 1;\n', encoding='utf-8')
    r = run_build(sources)
    assert r.returncode == 1 and re.search(r'src/main\.js:\d+: unknown form of export', r.stderr) and not (sources / PAGE).exists()


@pytest.mark.parametrize('name', [r[0] for r in builder.RETOUCHES])
def test_a_retouch_needs_its_text_exactly_once(route_planner, name):
    old = next(r[2] for r in builder.RETOUCHES if r[0] == name)
    assert old not in builder.retouch(route_planner)
    for page in (route_planner.replace(old, ''), route_planner + old):
        with pytest.raises(SystemExit, match='retouch "%s"' % name):
            builder.retouch(page)


MAP = 'src/ui/rp.js'


def text_of(module):
    return (ROOT / module).read_text(encoding='utf-8')


@pytest.mark.parametrize('module', builder.MAP_MODULES)
def test_every_name_the_map_modules_use_is_in_the_route_planner(route_planner, module):
    builder.verify_names(route_planner, module, text_of(module))


@pytest.mark.parametrize('old, new, name', [
    ('\nfunction setTapMode(', '\nfunction setTapModes(', 'setTapMode'), ('\nlet tapMode ', '\nlet tapModes ', 'tapMode'),
    ('    dcsToLl, rtmCompute,', '    rtmCompute,', 'RPMM.dcsToLl'), ('window.RPMM = ', 'window.RPMX = ', 'RPMM')])
def test_a_name_gone_from_the_route_planner_stops_the_build(route_planner, old, new, name):
    assert route_planner.count(old) == 1
    with pytest.raises(SystemExit, match=r'no longer has what src/ui/rp\.js uses: (.*, )?%s\b' % re.escape(name)):
        builder.verify_names(route_planner.replace(old, new), MAP, text_of(MAP))


@pytest.mark.parametrize('module', builder.MAP_MODULES)
def test_a_name_used_without_being_declared_stops_the_build(route_planner, module):
    with pytest.raises(SystemExit, match='%s .* does not list: persistState$' % re.escape(module)):
        builder.verify_names(route_planner, module, text_of(module) + '\nconst later = () => persistState();\n')


def test_no_other_module_names_the_route_planner(route_planner):
    names = set().union(*(builder.used_names(module, text_of(module))[0] for module in builder.MAP_MODULES))
    for path in sorted((ROOT / 'src').rglob('*.js')):
        relative = path.relative_to(ROOT).as_posix()
        if relative not in builder.MAP_MODULES:
            code = builder.bundle.mask(relative, path.read_text(encoding='utf-8'))
            words = set(re.findall(r'(?<![\w$.])[A-Za-z_$][\w$]*', code))
            own = set(re.findall(r'\b(?:const|let|function|class)\s+([\w$]+)', code))      # a function of ours may bear the same name
            assert not (names - own) & words, relative
