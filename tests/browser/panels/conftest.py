"""The page with its terrain, which a route serves in the place of the network."""
import re

import pytest

from common import ROOT
from flights import ROUTE, put_flight
from user import ANY_ORIGIN, EMPTY_TILE, TERRAIN, Mission


@pytest.fixture
def online(browser):
    """online(width, height, language=…, touch=…, terrain=…, allow=…): the page, with a network that only has the terrain.

    `terrain` is what the address of the terrain answers: its bytes, or a function of the route. `allow`: the messages of the console that
    the test expects; any other error fails it."""
    contexts, errors = [], []

    def run(width=1440, height=900, language='fr', touch=False, terrain=None, allow=None, script=None, address=None):
        context = browser.new_context(viewport={'width': width, 'height': height}, locale=language, has_touch=touch, is_mobile=touch)
        contexts.append(context)
        context.set_default_timeout(15000)
        context.route(EMPTY_TILE, lambda route: route.fulfill(status=204, headers=ANY_ORIGIN))
        answer = terrain if callable(terrain) else lambda route: route.fulfill(body=terrain or TERRAIN.read_bytes(), headers=ANY_ORIGIN)
        context.route('**/*.mgt', answer)
        if script:
            context.add_init_script(script)
        page = context.new_page()
        expected = lambda text: allow and re.search(allow, text)
        page.on('console', lambda m: errors.append(m.text) if m.type in ('error', 'warning') and not expected(m.text) else None)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(address or (ROOT / 'dist' / 'dcs_mission_generator.html').as_uri())
        page.wait_for_function('window.missionGenerator')
        return Mission(page, language)

    yield run
    for context in contexts:
        context.close()
    assert errors == []


@pytest.fixture
def new_flight(online):
    """new_flight(type=…, count=…, player=…): the page with this flight chosen, everything folded."""
    def start(width=1440, height=900, language='fr', touch=False, **more):
        mission = online(width, height, language, touch).with_terrain()
        mission.start('blank')
        mission.base = mission.ask('list_airbases', near=ROUTE[0]['pos'], text='Rayak', limit=1)['airbases'][0]['id']
        mission.id = put_flight(mission, **more)
        mission.select('group', mission.id)
        mission.tab('mission')
        return mission
    return start
