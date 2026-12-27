"""What the Python tests share: where the repository is, the clone of Mission Plan, a copy of the sources to build in."""
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT), str(ROOT / 'tools')]
SOURCES = ['build_mission_generator.py', 'version_block.py', 'mission_plan_base.json', 'src', 'tools', 'data', 'assets']


@pytest.fixture(scope='session')
def mission_plan():
    """The clone of Mission Plan: MG_MP, or a folder next to this one."""
    path = Path(os.environ.get('MG_MP') or ROOT.parent / 'dcs-mission-plan')
    if not (path / 'build_route_planner.py').is_file():
        pytest.fail('no clone of dcs-mission-plan: set MG_MP to one, at the commit of mission_plan_base.json')
    return path


@pytest.fixture
def sources(tmp_path):
    """A copy of the sources, which a test may change."""
    work = tmp_path / 'sources'
    work.mkdir()
    for name in SOURCES:
        if (ROOT / name).is_dir():
            shutil.copytree(ROOT / name, work / name, ignore=shutil.ignore_patterns('*.mgt', '__pycache__'))
        elif (ROOT / name).is_file():
            shutil.copy(ROOT / name, work / name)
    return work


@pytest.fixture
def run_build(mission_plan):
    """run_build(folder, *options, clone=…): runs the build script of this folder."""
    def run(folder, *options, clone=mission_plan):
        command = [sys.executable, '-B', str(Path(folder) / 'build_mission_generator.py'), '--mp', str(clone), *options]
        return subprocess.run(command, capture_output=True, text=True)
    return run
