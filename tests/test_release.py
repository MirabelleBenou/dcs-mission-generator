"""tools/release.py: a real git repository in a temporary folder, a fake GitHub API, never the network."""
import hashlib
import io
import json
import subprocess
import zipfile
from pathlib import Path

import pytest

import common  # noqa: F401
import release

REPO, TAG, BRANCH, TRIAL = 'owner/tool', 'MG-V2.0.0', 'release/MG-V2.0.0', 'release/essai-one'
TOKEN = 'ghs_TOPSECRETTOKEN0123456789'
NUMBERS = 'Each release is tagged `MG-V<major>.<minor>.<patch>`.\n\nBetween two releases, the page shows its build number.'
CHANGELOG = f'# Changelog\n\n### Version numbers\n\n{NUMBERS}\n\n## Unreleased\n\n## {TAG} — 2026-11-20\n\n- one thing\n'
NOTES = f'What is new.\n\n## Version numbers\n\n{NUMBERS}\n'
PAGE = b'<!DOCTYPE html>' + bytes(range(256)) * 40
NAME = 'dcs_mission_generator.html'


def git(cwd, *args):
    r = subprocess.run(['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', *args], cwd=str(cwd), capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return r.stdout.strip()


class FakeApi:
    """The answers of GitHub, and what was asked."""

    def __init__(self):
        self.writes, self.releases, self.tags, self.received, self.fail = [], {}, {}, {}, {}

    def request(self, method, path, corps=None, fichier=None):
        if method != 'GET':
            self.writes.append(method)
        for (m, part), answer in self.fail.items():
            if m == method and part in path:
                return answer
        last = path.rsplit('/', 1)[1]
        if 'uploads.github.com' in path:
            self.received[path.split('name=')[1]] = Path(fichier).read_bytes()
            return 201, {}
        if method == 'POST':
            self.releases[1] = dict(corps, id=1, upload_url='https://uploads.github.com/x{?name}')
            return 201, self.releases[1]
        if method == 'PATCH':
            self.releases[1].update(corps)
            self.tags[TAG] = self.releases[1]['target_commitish']
            return 200, self.releases[1]
        if method == 'DELETE':
            self.releases.clear()
            return 204, None
        if '/git/ref/tags/' in path:
            return (200, {'object': {'type': 'commit', 'sha': self.tags[last]}}) if last in self.tags else (404, None)
        if '/assets?' in path:
            return 200, [{'name': n, 'size': len(b)} for n, b in self.received.items()]
        return 200, self.releases[1] if '/releases/tags/' in path else list(self.releases.values())


class Case:
    """An origin with a commit on main and a release branch; run() plays the action on it."""

    def __init__(self, folder, branch=BRANCH, changelog=CHANGELOG, notes=NOTES, files=None, manifest=None, main_moves=False,
                 other_file=False):
        self.origin, self.branch, self.api = folder / 'origin.git', branch, FakeApi()
        work, files = folder / 'work', files or {NAME: PAGE}
        git(folder, 'init', '-q', '--bare', '-b', 'main', str(self.origin))
        git(folder, 'clone', '-q', str(self.origin), str(work))
        git(work, 'checkout', '-q', '-B', 'main')
        self.commit = self.push(work, 'main', {'CHANGELOG.md': changelog.encode()})
        git(work, 'checkout', '-q', '-b', branch)
        assets = {n: b if isinstance(b, bytes) else b''.join(b) for n, b in files.items()}
        described = {'tag': TAG, 'title': 'Two', 'commit': self.commit,
                     'assets': [{'name': n, 'size': len(b), 'sha256': hashlib.sha256(b).hexdigest()} for n, b in assets.items()]}
        tree = {'.release/notes.md': notes.encode(), '.release/manifest.json': json.dumps(described | (manifest or {})).encode()}
        for name, content in files.items():
            parts = {'': content} if isinstance(content, bytes) else {'.part%03d' % i: part for i, part in enumerate(content, 1)}
            tree.update({'.release/assets/%s%s' % (name, end): part for end, part in parts.items()})
        self.push(work, branch, tree | ({'README.md': b'x'} if other_file else {}))
        if main_moves:
            git(work, 'checkout', '-q', 'main')
            self.push(work, 'main', {'later.txt': b'x'})
        git(folder, 'clone', '-q', str(self.origin), 'action')
        git(folder / 'action', 'checkout', '-q', '--detach', 'origin/' + branch)
        self.deps = release.Deps(release.Git(folder / 'action'), self.api, REPO, TOKEN)

    @staticmethod
    def push(work, branch, tree):
        for name, content in tree.items():
            (work / name).parent.mkdir(parents=True, exist_ok=True)
            (work / name).write_bytes(content)
        git(work, 'add', '--', *tree)
        git(work, 'commit', '-q', '-m', 'files')
        git(work, 'push', '-q', 'origin', branch)
        return git(work, 'rev-parse', 'HEAD')

    def run(self):
        return release.run(self.deps, self.branch)

    def answer(self, name='FAILED.md'):
        return git(self.origin, 'show', '%s:.release/%s' % (self.branch, name))


def archive(page):
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr(NAME, page)
        z.writestr('data/syria.mgt', b'terrain')
    return out.getvalue()


def test_a_release_is_published_and_its_branch_deleted(tmp_path):
    files = {NAME: [PAGE[:3000], PAGE[3000:]], 'dcs_mission_generator_offline.zip': archive(PAGE)}
    case = Case(tmp_path, files=files)
    assert case.run() == 0
    assert case.api.received == {NAME: PAGE, 'dcs_mission_generator_offline.zip': files['dcs_mission_generator_offline.zip']}
    assert case.api.tags == {TAG: case.commit} and case.api.releases[1]['draft'] is False and case.api.releases[1]['body'] == NOTES
    assert git(case.origin, 'branch', '--format=%(refname:short)') == 'main'


DEV = b' data-dev-build '
REFUSED = {
    'another tag': (dict(manifest={'tag': 'MG-V1.0.0'}), '1'), 'an unknown key': (dict(manifest={'more': 1}), '1'),
    'the tag of another tool': (dict(branch='release/MM-V2.0.0', manifest={'tag': 'MM-V2.0.0'}), '1'),
    'main has moved': (dict(main_moves=True), '2'), 'a change outside .release': (dict(other_file=True), '2'),
    'no title in the changelog': (dict(changelog=CHANGELOG.replace(f'## {TAG} — 2026-11-20', f'## {TAG}')), '3'),
    'a wrong name': (dict(files={'page.html': PAGE}), '5'), 'an archive that is not one': (dict(files={'dcs_a.zip': b'PK'}), '5'),
    'a development build': (dict(files={NAME: PAGE + DEV}), '5'),
    'cut between two parts': (dict(files={NAME: [PAGE + DEV[:7], DEV[7:]]}), '5'),
    'in the archive': (dict(files={'dcs_a.zip': archive(PAGE + DEV)}), '5'), 'other content': (dict(manifest={'assets': [
        {'name': NAME, 'size': len(PAGE), 'sha256': '0' * 64}]}), '5'),
    'empty notes': (dict(notes=' \n'), '6'), 'notes that do not explain the numbers': (dict(notes='What is new.'), '7'),
}


@pytest.mark.parametrize('name', REFUSED)
def test_a_check_that_fails_publishes_nothing_and_says_why(tmp_path, name):
    options, check = REFUSED[name]
    case = Case(tmp_path, **options)
    assert case.run() == 1
    assert case.api.writes == [] and 'Control or step: %s\n' % check in case.answer()


@pytest.mark.parametrize('taken', ['tag', 'draft'])
def test_a_number_already_taken_is_refused(tmp_path, taken):
    case = Case(tmp_path)
    if taken == 'tag':
        case.api.tags[TAG] = 'a' * 40
    else:
        case.api.releases[7] = {'id': 7, 'tag_name': TAG, 'draft': True}
    assert case.run() == 1 and case.api.writes == [] and 'Control or step: 4\n' in case.answer()


def test_a_failed_upload_leaves_no_draft_and_never_shows_the_token(tmp_path, capsys):
    case = Case(tmp_path)
    case.api.fail[('POST', 'uploads.github.com')] = (403, {'message': 'denied for ' + TOKEN})
    assert case.run() == 1
    assert case.api.writes == ['POST', 'POST', 'DELETE'] and case.api.releases == {}
    assert 'draft release was deleted' in case.answer() and 'denied for ***' in case.answer()
    assert TOKEN not in case.answer() + capsys.readouterr().out


def test_a_trial_checks_everything_and_publishes_nothing(tmp_path):
    case = Case(tmp_path, branch=TRIAL, main_moves=True)
    assert case.run() == 0 and case.api.writes == []
    assert [line.split(' - ')[0] for line in case.answer('CHECK.md').splitlines()] == ['%d. OK' % n for n in range(1, 8)]


def test_without_a_manifest_nothing_happens(tmp_path):
    case = Case(tmp_path)
    (case.deps.root / '.release' / 'manifest.json').unlink()
    assert case.run() == 0 and case.api.writes == []
