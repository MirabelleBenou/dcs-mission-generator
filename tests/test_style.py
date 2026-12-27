"""The rules of ARCHITECTURE.md that a machine can check."""
import pytest

from conftest import ROOT

FILES = sorted([*ROOT.glob('*.py'), *(p for folder in ('src', 'tools', 'tests') for p in (ROOT / folder).rglob('*')
                                      if p.suffix in ('.js', '.css', '.py'))])


@pytest.mark.parametrize('path', FILES, ids=lambda p: p.relative_to(ROOT).as_posix())
def test_600_lines_of_140_characters_at_most(path):
    lines = path.read_text(encoding='utf-8').splitlines()
    assert len(lines) <= 600
    assert not [n for n, line in enumerate(lines, 1) if len(line) > 140]
