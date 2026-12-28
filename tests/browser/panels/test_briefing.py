"""The tab of the briefing: lines corrected, added and taken away, who sees the drawings on the F10 map, the map of the briefing screen,
the notes of whoever runs the mission."""
import json
import re
import struct
import zipfile

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from test_open_and_keep import give, open_miz

SCREENS = [(390, 844, True), (1024, 768, True), (1440, 900, False)]
CIRCLE = {'id': 'c1', 'type': 'circle', 'name': 'Zone Nord', 'lat': 35.2, 'lon': 36.6, 'radiusNm': 4, 'color': '#c02020', 'showName': True}


@pytest.fixture(params=SCREENS, ids=lambda screen: str(screen[0]))
def mission(online, request):
    width, height, touch = request.param
    mission = online(width, height, touch=touch).with_terrain().draw('TIR-1')
    mission.press = lambda target: target.tap() if touch else target.click()
    mission.tab('briefing')
    return mission


def section(mission, name):
    page = mission.page
    return page.locator('.mg-briefing section', has=page.get_by_role('heading', name=mission.text(name) if '.' in name else name))


def test_a_line_is_added_taken_away_and_put_back(mission):
    page, part = mission.page, section(mission, 'Exécution')
    before = part.locator('.mg-line').all_inner_texts()

    def add():
        mission.press(part.get_by_role('button', name=mission.text('briefing.add')))
        part.locator('textarea').fill('Silence radio jusqu’à IP.')
        mission.press(part.get_by_role('button', name=mission.text('briefing.addIt'), exact=True))
    mission.step_in('briefing', add, 'op.correct')
    assert part.locator('.mg-line').all_inner_texts() == [*before, 'Silence radio jusqu’à IP.']
    assert mission.text('briefing.added') in part.inner_text()
    assert mission.text('briefing.typed', fr=1, en=0) in page.locator('.mg-panel').inner_text()

    def take_away():
        mission.press(part.locator('.mg-line').first)
        mission.press(part.get_by_role('button', name=mission.text('briefing.remove')))
    mission.step_in('briefing', take_away, 'op.correct')
    assert part.locator('.mg-line').all_inner_texts() == [*before[1:], 'Silence radio jusqu’à IP.']
    assert part.locator('.mg-unread').inner_text() == before[0] and mission.text('briefing.removed') in part.inner_text()
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    mission.press(part.get_by_role('button', name=mission.text('briefing.putBack')))
    assert part.locator('.mg-line').first.inner_text() == before[0]


def test_what_the_mission_no_longer_says_is_kept_for_whoever_wrote_it(online):
    mission = online().with_terrain().draw('TIR-1')
    mission.tab('briefing')
    line = section(mission, 'Vols').locator('.mg-line').first
    key = line.get_attribute('name').removeprefix('line.')
    mission.ask('set_briefing_line', key=key, text='Pleins complets.')
    mission.ask('delete_objects', refs=[{'kind': 'group', 'id': int(key.split('.')[-1])}])
    part = section(mission, 'Vols')
    assert part.locator('.mg-unread').inner_text() == 'Pleins complets.'
    mission.step(lambda: part.get_by_role('button', name=mission.text('briefing.keep'), exact=True).click(), 'op.correct')
    assert part.locator('.mg-line').last.inner_text() == 'Pleins complets.' and part.locator('.mg-unread').count() == 0


def given(mission):
    """The .miz, from whatever tab: on a phone, the button that gives it is under the first one."""
    if mission.page.locator('[data-tab=mission]:visible').count():
        mission.tab('mission')
    return give(mission).path()


def f10_of(path):
    """What a .miz has on its F10 map: the layer of each text and of each circle."""
    with zipfile.ZipFile(path) as archive:
        text = archive.read('mission').decode('utf-8')
    drawings = text[text.index('["drawings"]'):]
    return [layer for layer in ('Red', 'Blue', 'Common') if f'["layerName"] = "{layer}"' in drawings]


def test_a_layer_is_for_the_side_of_the_players_until_somebody_says_otherwise(mission):
    page = mission.page
    mission.fold('briefing.f10')
    assert page.get_by_text(mission.text('f10.none')).is_visible()
    layer = {'id': 'mine', 'name': 'Plan', 'visible': True, 'source': {'kind': 'drawn', 'file': ''}, 'items': [CIRCLE]}
    mission.ask('set_drawings', layers=[layer])
    assert mission.field('f10.mine=blue').get_attribute('aria-checked') == 'true'
    assert mission.summary('briefing.f10') == mission.texts['f10.summary.other'].replace('{n}', '2')           # the circle and its name
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    mission.step_in('briefing', lambda: mission.press(mission.field('f10.mine=all')), 'op.showDrawings')
    assert mission.field('f10.mine=all').get_attribute('aria-checked') == 'true'
    assert f10_of(given(mission)) == ['Common']


def map_of(path):
    """The map of the blue side in a .miz, as its width and its height, and what names it there; None without one."""
    with zipfile.ZipFile(path) as archive:
        if (name := 'l10n/DEFAULT/mission_generator_map_blue.png') not in archive.namelist():
            return None
        content, mission, resources = (archive.read(file) for file in (name, 'mission', 'l10n/DEFAULT/mapResource'))
    key = re.search(rb'\["(ResKey_ImageBriefing_\d+)"\] = "mission_generator_map_blue.png"', resources)[1]
    shown = mission[mission.index(b'["pictureFileNameB"]'):]
    assert key in shown[:shown.index(b'}')]
    assert content.startswith(b'\x89PNG\r\n\x1a\n')
    return struct.unpack('>II', content[16:24])


def test_the_map_is_shown_and_goes_in_the_miz_when_it_is_asked_for(mission):
    page = mission.page
    mission.fold('briefing.map')
    picture = page.locator('.mg-map-picture')
    picture.evaluate('image => image.decode()')
    assert picture.evaluate('image => image.naturalWidth') == 900
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    assert mission.summary('briefing.map') == mission.text('briefingMap.summary.out')
    box = mission.field('briefing.map')
    mission.step_in('briefing', lambda: mission.press(box), 'op.setBriefingMap')
    assert box.is_checked() and mission.summary('briefing.map') == mission.text('briefingMap.summary.in')

    assert map_of(given(mission)) == (900, 900)


def test_a_file_that_has_our_map_loses_it_when_it_is_no_longer_wanted(online, tmp_path):
    mission, path = online().with_terrain().draw('TIR-1'), tmp_path / 'with.miz'
    assert map_of(given(mission)) is None, 'nobody asked for it'
    mission.ask('set_briefing_line', key='dcs.map', text='yes')
    give(mission).save_as(path)
    open_miz(mission, path)
    mission.page.wait_for_function("missionGenerator.work.fileName === 'with'")
    assert map_of(given(mission)) == (900, 900)
    mission.ask('set_briefing_line', key='dcs.map', text=None)
    assert map_of(given(mission)) is None


def test_a_browser_that_cannot_draw_the_map_still_gives_the_mission_and_says_so(online):
    mission = online().with_terrain().draw('TIR-1')
    mission.ask('set_briefing_line', key='dcs.map', text='yes')
    mission.page.evaluate("void (HTMLImageElement.prototype.decode = () => Promise.reject(new DOMException('no', 'EncodingError')))")
    assert map_of(given(mission)) is None
    assert mission.page.locator('#toast').text_content() == mission.text('briefingMap.failed')


def test_the_notes_are_copied_and_say_the_radio_commands(online):
    mission = online().with_terrain().draw('APPUI-1', genre='support')
    page = mission.page
    page.context.grant_permissions(['clipboard-read', 'clipboard-write'])
    mission.tab('briefing')
    mission.fold('briefing.sheet')
    page.locator('.mg-panel [name="sheet.copy"]').click()
    page.get_by_text(mission.text('sheet.copied')).wait_for()
    copied = page.evaluate('navigator.clipboard.readText()')
    assert mission.text('sheet.commands') in copied and 'Demander le fumigène' in copied
    assert copied == page.locator('.mg-sheet').input_value(), json.dumps(copied, ensure_ascii=False)


def test_all_of_it_can_be_read_in_every_theme(online):
    mission = online(390, 844, touch=True).with_terrain().draw('TIR-1')
    page = mission.page
    mission.tab('briefing')
    part = section(mission, 'Exécution')
    part.locator('.mg-line').first.tap()
    part.get_by_role('button', name=mission.text('briefing.remove')).tap()
    for name in ('briefing.f10', 'briefing.map', 'briefing.sheet'):
        mission.fold(name)
    wrong = lambda: page.evaluate(CONTRAST) + page.evaluate(OVERFLOW)
    found = {theme: seen for theme in THEMES if not set_theme(page, theme) and (seen := wrong())}
    assert found == {}
