#!/usr/bin/env python3
"""Publishes a release of Mission Generator from a release/** branch. Run by .github/workflows/release.yml, never by hand.

The branch is a commit of main plus two files, and nothing else:

    .release/manifest.json   {"tag": "MG-V0.1.0", "title": "MG-V0.1.0: edit and strike", "commit": "<the 40 characters of the commit>"}
    .release/notes.md        the text of the release; it ends with "## Version numbers" and that paragraph of CHANGELOG.md, word for word

release/MG-V<x.y.z>     every check, then the pages are built from the commit and published with their SHA-256; the branch is deleted
release/essai-<name>    the same checks and the same build; publishes nothing and writes the result in .release/CHECK.md (a trial, which may
                        be done on another commit than the head of main)

A check that fails publishes nothing and writes .release/FAILED.md. Without a manifest nothing happens. The token is never written.
Reads GITHUB_REPOSITORY, GITHUB_REF_NAME, GITHUB_TOKEN and MG_MP (the clone of Mission Plan). Standard library only.
"""
import base64
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

FOLDER = '.release'
PAGE = 'dcs_mission_generator.html'
OFFLINE = 'dcs_mission_generator_offline_*.html'                 # one a theatre
RE_TAG = re.compile(r'MG-V(\d+\.\d+\.\d+)')
RE_TRIAL = re.compile(r'release/essai-[A-Za-z0-9._-]+')
RE_COMMIT = re.compile(r'[0-9a-f]{40}')
NUMBERS = 'Version numbers'
ROBOT = ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898283+github-actions[bot]@users.noreply.github.com']


class Failure(Exception):
    """A check or a step that failed; the message says what to do about it."""


# ---------------------------------------------------------------- git and GitHub

class Api:
    """The REST API of GitHub: request(method, path or address) -> (status, answer)."""

    def __init__(self, token, base='https://api.github.com'):
        self.token, self.base = token, base

    def request(self, method, path, body=None, file=None):
        headers = {'Authorization': 'Bearer ' + self.token, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
                   'User-Agent': 'mission-generator-release'}
        data = None
        if body is not None:
            data, headers['Content-Type'] = json.dumps(body).encode(), 'application/json'
        if file is not None:
            data, headers['Content-Type'] = file, 'text/html'
        address = path if path.startswith('https://') else self.base + path
        try:
            with urllib.request.urlopen(urllib.request.Request(address, data, headers, method=method), timeout=600) as answer:
                status, raw = answer.status, answer.read()
        except urllib.error.HTTPError as error:
            status, raw = error.code, error.read()
        try:
            return status, json.loads(raw) if raw else None
        except ValueError:
            return status, None


class Release:
    """One run of the action, on the branch that is checked out in `root`."""

    def __init__(self, root, branch, repo, api, mission_plan, token=''):
        self.root, self.branch, self.repo, self.api = Path(root), branch, repo, api
        self.mission_plan, self.token = mission_plan, token
        self.trial = bool(RE_TRIAL.fullmatch(branch))
        self.tag = self.title = self.commit = self.draft = None
        self.published = False
        self.files = {}             # name -> bytes

    def git(self, *args, check=True):
        r = subprocess.run(['git', *args], cwd=self.root, capture_output=True, text=True, encoding='utf-8')
        if check and r.returncode:
            raise Failure('git %s failed: %s' % (args[0], (r.stderr or r.stdout).strip()))
        return r.stdout if r.returncode == 0 else None

    def ask(self, method, path, ok=(200, 201, 204), **content):
        address = path if path.startswith('https://') else '/repos/%s/%s' % (self.repo, path)
        try:
            status, answer = self.api.request(method, address, **content)
        except OSError as error:
            raise Failure('GitHub does not answer (%s)' % error)
        if status not in ok:
            why = answer.get('message', '') if isinstance(answer, dict) else ''
            raise Failure('GitHub refused %s %s: %s %s' % (method, path.split('?')[0], status, why))
        return status, answer

    def of_commit(self, path):
        """The text of a file at the commit."""
        text = self.git('show', '%s:%s' % (self.commit, path), check=False)
        if text is None:
            raise Failure('%s is not in the commit' % path)
        return text

    def notes(self):
        path = self.root / FOLDER / 'notes.md'
        if not path.is_file():
            raise Failure('%s/notes.md is missing' % FOLDER)
        return path.read_text(encoding='utf-8')

    def scrub(self, text):
        for secret in filter(None, (self.token, self.token and base64.b64encode(('x-access-token:' + self.token).encode()).decode())):
            text = text.replace(secret, '***')
        return text

    # ------------------------------------------------------------ the checks: each returns what it saw

    def check_manifest(self):
        try:
            manifest = json.loads((self.root / FOLDER / 'manifest.json').read_text(encoding='utf-8'))
        except ValueError as error:
            raise Failure('manifest.json is not JSON (%s)' % error)
        keys = {'tag', 'title', 'commit'}
        if not isinstance(manifest, dict) or set(manifest) != keys or not all(isinstance(v, str) for v in manifest.values()):
            raise Failure('manifest.json must have a tag, a title and a commit, three texts and nothing else')
        self.tag, self.title, self.commit = manifest['tag'], manifest['title'].strip(), manifest['commit']
        if not RE_TAG.fullmatch(self.tag) or not RE_COMMIT.fullmatch(self.commit) or not self.title:
            raise Failure('the tag must be MG-V<x.y.z>, the commit 40 hexadecimal characters, the title not empty')
        if not self.trial and self.branch != 'release/' + self.tag:
            raise Failure('the branch %s is neither release/%s nor release/essai-<name>' % (self.branch, self.tag))
        return '%s, at %s' % (self.tag, self.commit)

    def check_commit(self):
        if self.git('merge-base', '--is-ancestor', self.commit, 'HEAD', check=False) is None:
            raise Failure('the branch does not start from the commit %s' % self.commit)
        changed = self.git('diff', '--name-only', '--no-renames', self.commit, 'HEAD').split('\n')
        others = [name for name in changed if name and not name.startswith(FOLDER + '/')]
        if others:
            raise Failure('the branch changes files outside %s/: %s' % (FOLDER, ', '.join(others[:5])))
        self.git('fetch', '--quiet', 'origin', '+refs/heads/main:refs/remotes/origin/main')
        head = self.git('rev-parse', 'refs/remotes/origin/main').strip()
        if head != self.commit and not self.trial:
            raise Failure('the commit is not the head of main, which is %s' % head)
        return 'only %s/ is added to the commit, which is %sthe head of main' % (FOLDER, '' if head == self.commit else 'not ')

    def check_version(self):
        text, number = self.of_commit('version_block.py'), RE_TAG.fullmatch(self.tag).group(1)
        suite, dev = re.search(r"(?m)^SUITE_VERSION = '([^']*)'$", text), re.search(r'(?m)^DEV_BUILD = (\d+)$', text)
        if not suite or not dev or suite.group(1) != number or dev.group(1) != '0':
            raise Failure("version_block.py must say SUITE_VERSION = '%s' and DEV_BUILD = 0" % number)
        return 'SUITE_VERSION = %s, DEV_BUILD = 0' % number

    def check_changelog(self):
        lines = self.of_commit('CHANGELOG.md').split('\n')
        title = next((line for line in lines if re.fullmatch(r'## %s — \d{4}-\d\d-\d\d' % re.escape(self.tag), line)), None)
        if not title:
            raise Failure('CHANGELOG.md has no line "## %s — YYYY-MM-DD"' % self.tag)
        return 'CHANGELOG.md has "%s"' % title

    def check_notes(self):
        wanted = section(self.of_commit('CHANGELOG.md'), '### ' + NUMBERS)
        if not wanted or section(self.notes(), '## ' + NUMBERS) != wanted:
            raise Failure('notes.md must end with "## %s" and that paragraph of CHANGELOG.md, word for word' % NUMBERS)
        if not self.notes().split('## ' + NUMBERS)[0].strip():
            raise Failure('notes.md says nothing of the release')
        return 'notes.md says what is new and how versions are numbered'

    def check_tag(self):
        if self.ask('GET', 'git/ref/tags/' + self.tag, ok=(200, 404))[0] == 200:
            raise Failure('the tag %s is already there' % self.tag)
        if any(release['tag_name'] == self.tag for release in self.ask('GET', 'releases?per_page=100')[1]):
            raise Failure('a release, maybe a draft, already has the tag %s' % self.tag)
        return '%s is free' % self.tag

    def check_tests(self):
        runs = self.ask('GET', 'actions/workflows/tests.yml/runs?per_page=1&head_sha=' + self.commit)[1]['workflow_runs']
        if not runs:
            raise Failure('the action Tests has not run on the commit')
        if runs[0]['conclusion'] != 'success':
            raise Failure('the last run of the action Tests on the commit is not green: %s' % runs[0]['html_url'])
        return 'the action Tests is green: %s' % runs[0]['html_url']

    def build(self):
        """The page and its offline copies, built here from the commit; the first one must be the page that the commit carries."""
        with tempfile.TemporaryDirectory(prefix='release-') as folder:
            for options in (['--check'], ['--offline', folder]):
                command = [sys.executable, '-B', str(self.root / 'build_mission_generator.py'), '--mp', str(self.mission_plan), *options]
                r = subprocess.run(command, capture_output=True, text=True)
                if r.returncode:
                    raise Failure('the build failed: %s' % (r.stderr or r.stdout).strip())
            offline = sorted(Path(folder).glob(OFFLINE))
            if not offline:
                raise Failure('the build gave no offline page')
            self.files = {PAGE: (self.root / 'dist' / PAGE).read_bytes(), **{path.name: path.read_bytes() for path in offline}}
        return 'built: ' + '; '.join('%s, %d bytes, SHA-256 %s' % (name, len(data), sha256(data)) for name, data in self.files.items())

    # ------------------------------------------------------------ publishing

    def body(self):
        """The notes, with the files and their SHA-256 before the paragraph on the numbers."""
        rows = ''.join('| `%s` | %.1f MB | `%s` |\n' % (name, len(data) / 1e6, sha256(data)) for name, data in self.files.items())
        news, numbers = self.notes().split('## ' + NUMBERS, 1)
        return '%s\n\n## Files\n\n| file | size | SHA-256 |\n|---|---|---|\n%s\n## %s%s' % (news.rstrip(), rows, NUMBERS, numbers)

    def publish(self):
        """A draft first: nobody sees anything until the files on GitHub are ours."""
        draft = self.ask('POST', 'releases', body={'tag_name': self.tag, 'target_commitish': self.commit, 'name': self.title,
                                                   'body': self.body(), 'draft': True, 'prerelease': False})[1]
        self.draft = 'releases/%d' % draft['id']
        for name, data in self.files.items():
            self.ask('POST', '%s?name=%s' % (draft['upload_url'].split('{')[0], urllib.parse.quote(name)), file=data)
        there = {asset['name']: (asset['size'], asset.get('digest')) for asset in self.ask('GET', self.draft + '/assets')[1]}
        for name, data in self.files.items():
            size, digest = there.get(name, (None, None))
            if size != len(data) or digest not in (None, 'sha256:' + sha256(data)):
                raise Failure('%s is not on GitHub as it was sent' % name)
        self.ask('PATCH', self.draft, body={'draft': False, 'make_latest': 'true'})
        self.draft, self.published = None, True
        tagged = self.ask('GET', 'git/ref/tags/' + self.tag)[1]['object']['sha']
        if tagged != self.commit:
            raise Failure('the tag is on %s' % tagged)
        self.git('push', 'origin', '--delete', self.branch)

    def answer(self, name, text):
        """Writes the result on the branch."""
        (self.root / FOLDER / name).write_text(text, encoding='utf-8', newline='\n')
        self.git('add', '-f', '--', '%s/%s' % (FOLDER, name))
        self.git(*ROBOT, 'commit', '-q', '-m', 'Release: %s' % name)
        self.git('push', 'origin', 'HEAD:refs/heads/' + self.branch)

    def run(self):
        """The exit code of the action."""
        if not (self.root / FOLDER / 'manifest.json').is_file():
            print('No %s/manifest.json: nothing to do.' % FOLDER)
            return 0
        said, name = [], ''
        steps = [self.check_manifest, self.check_commit, self.check_version, self.check_changelog, self.check_notes, self.check_tag,
                 self.check_tests, self.build] + ([] if self.trial else [self.publish])
        try:
            for step in steps:
                name = step.__name__.replace('check_', '')
                said.append('- OK, %s: %s' % (name, step() or 'done'))
            failed = False
        except Exception as failure:            # whatever it is, no draft may be left behind without a word
            said.append('- **FAILED, %s**: %s' % (name, failure if isinstance(failure, Failure) else repr(failure)))
            failed = True
            if self.draft:
                said.append(self.drop_draft())
            if self.published:
                said.append('- The release is published, and stays: finish by hand.')
        text = self.scrub('\n'.join(said) + '\n')
        print(text, flush=True)
        if self.trial or failed:
            try:
                self.answer('CHECK.md' if self.trial else 'FAILED.md', text)
            except Failure as failure:
                print(self.scrub('The branch could not be told: %s' % failure), flush=True)
        return int(failed)

    def drop_draft(self):
        try:
            self.ask('DELETE', self.draft)
            return '- The draft was deleted: nothing is published.'
        except Failure as failure:
            return '- The draft is still there, delete it by hand: %s' % failure


def section(text, title):
    """What is under a title, up to the next title of level two."""
    match = re.search(r'(?ms)^%s *\n(.*?)(?=^## |\Z)' % re.escape(title), text)
    return match.group(1).strip() if match else ''


def sha256(data):
    return hashlib.sha256(data).hexdigest()


if __name__ == '__main__':
    env = os.environ
    api = Api(env['GITHUB_TOKEN'], env.get('GITHUB_API_URL', 'https://api.github.com'))
    sys.exit(Release(os.getcwd(), env['GITHUB_REF_NAME'], env['GITHUB_REPOSITORY'], api, env['MG_MP'], env['GITHUB_TOKEN']).run())
