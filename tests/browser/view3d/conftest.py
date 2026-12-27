"""The page with the small terrain of the tests, and a network that has the relief and the map of DCS around it, or no network."""
import re

import pytest

from common import ROOT
from sight import ANY_ORIGIN, SPY, Page, answer

EVERYTHING = re.compile(r'^https?://')
# a browser without a graphics card reads each picture back to put it on the page, and complains about it; the view reads nothing back
WITHOUT_A_CARD = 'GPU stall due to ReadPixels'


@pytest.fixture
def page_with(browser):
    """page_with(width, height, network=…, script=…): a mission with the tanks of the tests. An error in the console fails the test."""
    contexts, errors = [], []

    def run(width=1280, height=800, language='fr', touch=False, network=True, script=''):
        context = browser.new_context(viewport={'width': width, 'height': height}, locale=language, has_touch=touch, is_mobile=touch,
                                      reduced_motion='reduce')
        contexts.append(context)
        context.set_default_timeout(20000)
        context.add_init_script(SPY + script)
        context.route(EVERYTHING, lambda route: route.fulfill(**answer(route.request.url), headers=ANY_ORIGIN))
        context.set_offline(not network)
        page = context.new_page()
        page.on('console', lambda m: errors.append(m.text) if m.type in ('error', 'warning') and WITHOUT_A_CARD not in m.text else None)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto((ROOT / 'dist' / 'dcs_mission_generator.html').as_uri())
        page.wait_for_function('window.missionGenerator')
        return Page(page, language).start(narrow=width < 1024)

    yield run
    for context in contexts:
        context.close()
    assert errors == []
