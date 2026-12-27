#!/usr/bin/env python3
"""Fetches DCS Mission Plan, at the commit pinned in mission_plan_base.json, into a new folder: what build_mission_generator.py --mp wants.

    python3 -B tools/fetch_mission_plan.py ../dcs-mission-plan

That commit alone, without the files of Git LFS, which the build does not read. Standard library only; needs git.
"""
import json
import os
import subprocess
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent / 'mission_plan_base.json'


def fetch(folder):
    base = json.loads(BASE.read_text(encoding='utf-8'))
    if folder.exists() and any(folder.iterdir()):
        raise SystemExit('[ERROR] %s is not empty' % folder)
    folder.mkdir(parents=True, exist_ok=True)

    def git(*args):
        subprocess.run(['git', '-C', str(folder), *args], check=True, env={**os.environ, 'GIT_LFS_SKIP_SMUDGE': '1'})
    try:
        git('init', '-q')
        git('remote', 'add', 'origin', base['repo'])
        git('fetch', '-q', '--depth', '1', 'origin', base['commit'])
        git('-c', 'advice.detachedHead=false', 'checkout', '-q', base['commit'])
    except (OSError, subprocess.CalledProcessError) as e:
        raise SystemExit('[ERROR] Mission Plan could not be fetched (%s)' % e)
    print('[OK] Mission Plan %s in %s' % (base['commit'][:12], folder))


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    fetch(Path(sys.argv[1]).resolve())
