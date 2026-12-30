"""tools/release.py: a real git repository in a temporary folder, a build that is a stub, a fake GitHub API, never the network."""
import json
import subprocess

import pytest

import common
import release

REPO, TAG, BRANCH, TRIAL = 'owner/tool', 'MG-V2.0.0', 'release/MG-V2.0.0', 'release/essai-one'
TOKEN = 'ghs_TOPSECRETTOKEN0123456789'
NUMBERS = 'Each release is tagged `MG-V<major>.<minor>.<patch>`.\n\nBetween two releases, the page shows its build number.'
CHANGELOG = f'# Changelog\n\n### Version numbers\n\n{NUMBERS}\n\n## Unreleased\n\n## {TAG} — 2026-11-20\n\n- one thing\n'
NOTES = f'What is new.\n\n## Version numbers\n\n{NUMBERS}\n'
VERSION = "SUITE_VERSION = '2.0.0'\nDEV_BUILD = 0\n"
PAGE, WITH_TERRAIN = '<!DOCTYPE html>the page', '<!DOCTYPE html>the page and its terrain, '
OFFLINE = [release.OFFLINE.replace('*', theatre) for theatre in ('here', 'there')]
BUILD = f'''import sys
assert sys.argv[1] == '--mp' and sys.argv[2] == 'the clone'
if sys.argv[3] == '--check':
    sys.exit(open('dist/{release.PAGE}').read() != {PAGE!r} and 'dist is not what this source builds')
for name in {OFFLINE!r}:
    open(sys.argv[4] + '/' + name, 'w').write({WITH_TERRAIN!r} + name)
'''
COMMIT = {'CHANGELOG.md': CHANGELOG, 'version_block.py': VERSION, 'build_mission_generator.py': BUILD, 'dist/' + release.PAGE: PAGE}


def git(cwd, *args):
    r = subprocess.run(['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', *args], cwd=str(cwd), capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()


class FakeApi:
    """The answers of GitHub, and what was asked."""

    def __init__(self):
        self.writes, self.releases, self.tags, self.received, self.fail = [], {}, {}, {}, {}
        self.runs = [{'conclusion': 'success', 'html_url': 'https://example.com/run'}]
        self.asked_tests_of = None

    def request(self, method, path, body=None, file=None):
        if method != 'GET':
            self.writes.append(method)
        for (m, part), answer in self.fail.items():
            if m == method and part in path:
                return answer
        last = path.rsplit('/', 1)[1]
        if 'uploads.github.com' in path:
            self.received[path.split('name=')[1]] = file
            return 201, {}
        if method == 'POST':
            self.releases[1] = {**body, 'id': 1, 'upload_url': 'https://uploads.github.com/x{?name}'}
            return 201, self.releases[1]
        if method == 'PATCH':
            self.releases[1].update(body)
            self.tags[TAG] = self.releases[1]['target_commitish']
            return 200, self.releases[1]
        if method == 'DELETE':
            self.releases.clear()
            return 204, None
        if '/actions/workflows/tests.yml/runs' in path:
            self.asked_tests_of = path.split('head_sha=')[1]
            return 200, {'workflow_runs': self.runs}
        if '/git/ref/tags/' in path:
            return (200, {'object': {'type': 'commit', 'sha': self.tags[last]}}) if last in self.tags else (404, None)
        if path.endswith('/assets'):
            return 200, [{'name': n, 'size': len(b), 'digest': 'sha256:' + release.sha256(b)} for n, b in self.received.items()]
        return 200, list(self.releases.values())


class Case:
    """An origin with a commit on main and a release branch; run() plays the action on it."""

    def __init__(self, folder, branch=BRANCH, commit=None, notes=NOTES, manifest=None, main_moves=False, other_file=False):
        self.origin, self.branch, self.api = folder / 'origin.git', branch, FakeApi()
        work = folder / 'work'
        git(folder, 'init', '-q', '--bare', '-b', 'main', str(self.origin))
        git(folder, 'clone', '-q', str(self.origin), str(work))
        git(work, 'checkout', '-q', '-B', 'main')
        self.commit = self.push(work, 'main', COMMIT | (commit or {}))
        git(work, 'checkout', '-q', '-b', branch)
        described = {'tag': TAG, 'title': 'Two', 'commit': self.commit} | (manifest or {})
        files = {'.release/notes.md': notes, '.release/manifest.json': json.dumps(described)}
        self.push(work, branch, files | ({'README.md': 'x'} if other_file else {}))
        if main_moves:
            git(work, 'checkout', '-q', 'main')
            self.push(work, 'main', {'later.txt': 'x'})
        git(folder, 'clone', '-q', str(self.origin), 'action')
        self.root = folder / 'action'
        git(self.root, 'checkout', '-q', '--detach', 'origin/' + branch)

    @staticmethod
    def push(work, branch, tree):
        for name, content in tree.items():
            (work / name).parent.mkdir(parents=True, exist_ok=True)
            (work / name).write_text(content, encoding='utf-8')
        git(work, 'add', '--', *tree)
        git(work, 'commit', '-q', '-m', 'files')
        git(work, 'push', '-q', 'origin', branch)
        return git(work, 'rev-parse', 'HEAD')

    def run(self, monkeypatch):
        monkeypatch.chdir(self.root)
        return release.Release(self.root, self.branch, REPO, self.api, 'the clone', TOKEN).run()

    def answer(self, name='FAILED.md'):
        return git(self.origin, 'show', '%s:.release/%s' % (self.branch, name))


def test_a_release_builds_its_files_and_deletes_its_branch(tmp_path, monkeypatch):
    case = Case(tmp_path)
    assert case.run(monkeypatch) == 0
    assert case.api.received == {release.PAGE: PAGE.encode(), **{name: (WITH_TERRAIN + name).encode() for name in OFFLINE}}
    published = case.api.releases[1]
    assert case.api.tags == {TAG: case.commit} and case.api.asked_tests_of == case.commit and published['draft'] is False
    assert published['body'].startswith('What is new.') and published['body'].endswith(NOTES.split('What is new.\n\n')[1])
    assert all(release.sha256(data) in published['body'] for data in case.api.received.values())
    assert git(case.origin, 'branch', '--format=%(refname:short)') == 'main'


REFUSED = {
    'another tag': (dict(manifest={'tag': 'MG-V1.0.0'}), 'manifest'),
    'an unknown key': (dict(manifest={'assets': '[]'}), 'manifest'),
    'the tag of another tool': (dict(branch='release/MM-V2.0.0', manifest={'tag': 'MM-V2.0.0'}), 'manifest'),
    'a commit that is not there': (dict(manifest={'commit': 'a' * 40}), 'commit'),
    'main has moved': (dict(main_moves=True), 'commit'),
    'a change outside .release': (dict(other_file=True), 'commit'),
    'a development build': (dict(commit={'version_block.py': VERSION.replace('= 0', '= 3')}), 'version'),
    'another number': (dict(commit={'version_block.py': VERSION.replace('2.0.0', '1.9.0')}), 'version'),
    'no title in the changelog': (dict(commit={'CHANGELOG.md': CHANGELOG.replace(f'## {TAG} — 2026-11-20', f'## {TAG}')}), 'changelog'),
    'notes that say nothing': (dict(notes=NOTES.replace('What is new.', '')), 'notes'),
    'notes that do not explain the numbers': (dict(notes='What is new.'), 'notes'),
    'a page that is not what the source builds': (dict(commit={'dist/' + release.PAGE: 'old'}), 'build'),
}


@pytest.mark.parametrize('name', REFUSED)
def test_a_check_that_fails_publishes_nothing_and_says_why(tmp_path, monkeypatch, name):
    options, check = REFUSED[name]
    case = Case(tmp_path, **options)
    assert case.run(monkeypatch) == 1
    assert case.api.writes == [] and '**FAILED, %s**' % check in case.answer()


@pytest.mark.parametrize('runs', [[], [{'conclusion': None, 'html_url': 'x'}], [{'conclusion': 'failure', 'html_url': 'x'}]],
                         ids=['none', 'running', 'red'])
def test_the_tests_must_be_green_on_the_commit(tmp_path, monkeypatch, runs):
    case = Case(tmp_path)
    case.api.runs = runs
    assert case.run(monkeypatch) == 1 and case.api.writes == [] and '**FAILED, tests**' in case.answer()


@pytest.mark.parametrize('taken', ['tag', 'draft'])
def test_a_number_already_taken_is_refused(tmp_path, monkeypatch, taken):
    case = Case(tmp_path)
    if taken == 'tag':
        case.api.tags[TAG] = 'a' * 40
    else:
        case.api.releases[7] = {'id': 7, 'tag_name': TAG, 'draft': True}
    assert case.run(monkeypatch) == 1 and case.api.writes == [] and '**FAILED, tag**' in case.answer()


def test_a_failed_upload_leaves_no_draft_and_never_shows_the_token(tmp_path, monkeypatch, capsys):
    case = Case(tmp_path)
    case.api.fail[('POST', 'uploads.github.com')] = (403, {'message': 'denied for ' + TOKEN})
    assert case.run(monkeypatch) == 1
    assert case.api.writes == ['POST', 'POST', 'DELETE'] and case.api.releases == {}
    assert 'nothing is published' in case.answer() and 'denied for ***' in case.answer()
    assert TOKEN not in case.answer() + capsys.readouterr().out


def test_a_trial_checks_and_builds_everything_and_publishes_nothing(tmp_path, monkeypatch):
    case = Case(tmp_path, branch=TRIAL, main_moves=True)
    assert case.run(monkeypatch) == 0 and case.api.writes == []
    said = case.answer('CHECK.md')
    steps = ['manifest', 'commit', 'version', 'changelog', 'notes', 'tag', 'tests', 'build']
    assert [line.split(':')[0] for line in said.splitlines()] == ['- OK, ' + step for step in steps]
    assert release.sha256(PAGE.encode()) in said and all(release.sha256((WITH_TERRAIN + name).encode()) in said for name in OFFLINE)
    assert git(case.origin, 'tag') == ''


def test_without_a_manifest_nothing_happens(tmp_path, monkeypatch):
    case = Case(tmp_path)
    (case.root / '.release' / 'manifest.json').unlink()
    assert case.run(monkeypatch) == 0 and case.api.writes == []


def test_the_real_files_are_those_that_the_tool_reads():
    """The words that release.py looks for in version_block.py and CHANGELOG.md are the ones of this repository."""
    version = (common.ROOT / 'version_block.py').read_text(encoding='utf-8')
    assert "\nSUITE_VERSION = '" in version and '\nDEV_BUILD = ' in version
    assert release.section((common.ROOT / 'CHANGELOG.md').read_text(encoding='utf-8'), '### Version numbers')
