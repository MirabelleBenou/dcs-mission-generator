"""The map with a mission on it, for a mouse on a desk, for a finger on a tablet and on a phone."""
import pytest

from editor import Editor

HANDS = {'mouse': (1440, 900, False), 'tablet': (1024, 768, True), 'phone': (390, 844, True)}


@pytest.fixture(params=HANDS)
def editor(request, open_page):
    width, height, finger = HANDS[request.param]
    return Editor(open_page(width, height, touch=finger), finger).start()


@pytest.fixture
def desk(open_page):
    return Editor(open_page()).start()
