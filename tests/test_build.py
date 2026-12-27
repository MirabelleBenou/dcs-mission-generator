"""build_mission_generator.py: the pinned clone, the same bytes twice, --check, the retouches, the names of the Route Planner."""
import json
import re
import subprocess

import pytest

import build_mission_generator as builder
from conftest import ROOT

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
    git(clone, 'add', 'build_route_planner.py')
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


def map_module():
    return (ROOT / builder.MAP_MODULE).read_text(encoding='utf-8')


def test_every_name_the_map_module_uses_is_in_the_route_planner(route_planner):
    builder.verify_names(route_planner, map_module())


@pytest.mark.parametrize('old, new, name', [
    ('\nfunction setTapMode(', '\nfunction setTapModes(', 'setTapMode'), ('\nlet tapMode ', '\nlet tapModes ', 'tapMode'),
    ('    dcsToLl, rtmCompute,', '    rtmCompute,', 'RPMM.dcsToLl'), ('window.RPMM = ', 'window.RPMX = ', 'RPMM')])
def test_a_name_gone_from_the_route_planner_stops_the_build(route_planner, old, new, name):
    assert route_planner.count(old) == 1
    with pytest.raises(SystemExit, match=r'no longer has what src/ui/rp\.js uses: (.*, )?%s\b' % re.escape(name)):
        builder.verify_names(route_planner.replace(old, new), map_module())


def test_a_name_used_without_being_declared_stops_the_build(route_planner):
    with pytest.raises(SystemExit, match='does not list: persistState$'):
        builder.verify_names(route_planner, map_module() + '\nconst later = () => persistState();\n')


def test_no_other_module_names_the_route_planner(route_planner):
    names, _members, _words = builder.used_names(map_module())
    for path in sorted((ROOT / 'src').rglob('*.js')):
        relative = path.relative_to(ROOT).as_posix()
        if relative != builder.MAP_MODULE:
            code = builder.bundle.mask(relative, path.read_text(encoding='utf-8'))
            assert not names & set(re.findall(r'(?<![\w$.])[A-Za-z_$][\w$]*', code)), relative
