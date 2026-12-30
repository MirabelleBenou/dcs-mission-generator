"""« About »: what the licences ask every interface to show."""
import re

import pytest

from checks import CONTRAST, OVERFLOW, THEMES, set_theme

ATTRIBUTION = 'Based on Mission Plan by MirabelleBenou and the 4th VEAW virtual wing — https://github.com/MirabelleBenou/dcs-mission-plan'


@pytest.mark.parametrize('language', ['fr', 'en'])
@pytest.mark.parametrize('door', ['foot', 'map'])
def test_the_notices_are_one_touch_away_from_the_panel_and_from_the_map(online, language, door):
    mission = online(language=language).with_terrain()
    page = mission.page
    page.locator('.mg-panel [name=about]' if door == 'foot' else '#map .rp-info').click()
    window = page.locator('.mg-window')
    said = window.inner_text()
    assert ATTRIBUTION in re.sub(r'\s+', ' ', said)
    assert window.get_by_role('link', name='https://github.com/MirabelleBenou/dcs-mission-plan', exact=True).is_visible()
    # the terrain says its sources in English; the page says them in its own language, and none is left out
    credits, sources = (page.evaluate(f'missionGenerator.terrain.{name}') for name in ('credits', 'sources'))
    shown = window.locator('section', has=page.get_by_role('heading', name=mission.text('about.terrain'), exact=True))
    assert mission.text('source.credits') in said and shown.locator('li').count() == len(sources)
    if mission.text('source.credits') == credits:
        assert all(source in said for source in sources)
    else:
        assert shown.locator('[lang=en]').count() == sum(source.startswith('syria-') for source in sources)
    for words in (page.evaluate('MG_BUILD.version'), 'https://github.com/MirabelleBenou/dcs-mission-generator', 'AGPL', 'pydcs',
                  'LGPL-3.0-or-later', '© Eagle Dynamics', 'Copyright (C) 2026 MirabelleBenou', mission.text('about.dcs.text')):
        assert words in said, words
    page.keyboard.press('Escape')
    assert window.count() == 0
    assert page.locator('.leaflet-control-attribution').is_visible() is (door == 'map')     # those of the background are on the map


def test_the_door_of_the_map_opens_every_time(online):
    page = online().page
    for _ in range(3):
        page.locator('#map .rp-info').click()
        assert page.locator('.mg-window').count() == 1
        page.keyboard.press('Escape')
        assert page.locator('.mg-window').count() == 0


def test_the_page_says_how_far_dcs_has_gone_wherever_a_mission_can_leave_it(online):
    mission = online()
    page, state = mission.page, mission.page.evaluate('MG_BUILD.inDcs')
    said = f"{mission.text(f'inDcs.{state}.title')} {mission.text(f'inDcs.{state}.text')}"
    notice = page.locator('.mg-notice', has_text=said)
    assert notice.is_visible()
    page.locator('.mg-panel [name=about]').click()
    assert page.locator('.mg-window').locator(notice).is_visible()
    page.keyboard.press('Escape')
    mission.start('blank')
    page.locator('.mg-foot .mg-primary').click()
    assert page.locator('.mg-window').locator(notice).is_visible()


def test_the_notices_can_be_read_in_every_theme_on_a_phone(online):
    mission = online(360, 740)
    page = mission.page
    page.locator('.mg-panel [name=about]').click()
    for theme in THEMES:
        set_theme(page, theme)
        assert page.evaluate(OVERFLOW) + page.evaluate(CONTRAST) == [], theme
