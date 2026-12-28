"""The page with its terrain, which a route serves in the place of the network."""
import re

import pytest

from common import ROOT
from fake_ready_room import ASKED, HERE, ReadyRoom
from user import ANY_ORIGIN, EMPTY_TILE, TERRAIN, Mission


@pytest.fixture
def online(browser):
    """online(width, height, language=…, touch=…, terrain=…, allow=…): the page, with a network that only has the terrain.

    `terrain` is what the address of the terrain answers: its bytes, or a function of the route. `allow`: the messages of the console that
    the test expects; any other error fails it. `serve(context)`: what else answers, before the page opens; the clock is then in Paris."""
    contexts, errors = [], []

    def run(width=1440, height=900, language='fr', touch=False, terrain=None, allow=None, script=None, address=None,
            serve=None):
        context = browser.new_context(viewport={'width': width, 'height': height}, locale=language, has_touch=touch, is_mobile=touch,
                                      timezone_id='Europe/Paris' if serve else None)
        contexts.append(context)
        context.set_default_timeout(15000)
        context.route(EMPTY_TILE, lambda route: route.fulfill(status=204, headers=ANY_ORIGIN))
        answer = terrain if callable(terrain) else lambda route: route.fulfill(body=terrain or TERRAIN.read_bytes(), headers=ANY_ORIGIN)
        context.route('**/*.mgt', answer)
        if serve:
            serve(context)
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
def in_ready_room(online):
    """in_ready_room(query, fails=…, wing=…, screen=…, **said): the page served by a false Ready Room, which says `said` of the session,
    and that Ready Room. `fails`: what it refuses, {} when that comes later; `screen`: what `online` is given."""
    page = (ROOT / 'dist' / 'dcs_mission_generator.html').read_text(encoding='utf-8')

    def run(query=ASKED, fails=None, wing=None, screen=None, **said):
        room = ReadyRoom(page, **({'wing': wing} if wing else {}), **said)
        room.fails.update(fails or {})
        allow = None if fails is None else 'Failed to load resource'
        return online(address=HERE + query, serve=room.serve, allow=allow, **(screen or {})), room
    return run
