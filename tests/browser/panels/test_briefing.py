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


def test_a_line_says_who_reads_it_and_when_it_was_written_for_players_who_knew_more(mission):
    page = mission.page
    page.evaluate("missionGenerator.setWork({ intel: 'exact' })")
    for name, readers in (('Météo', mission.text('briefing.readBy.all')), ('Vols', mission.text('briefing.readBy.side', side='bleu'))):
        part = section(mission, name)
        mission.press(part.get_by_role('button', name=mission.text('briefing.add')))
        assert readers in part.inner_text()
        part.locator('textarea').fill('Le radar est au pied du pont.')
        mission.press(part.get_by_role('button', name=mission.text('briefing.addIt'), exact=True))
        assert f"{mission.text('briefing.added')} {readers}" in part.inner_text()
    warned = mission.text('briefing.higher', level=mission.text('told.exact'))
    assert page.get_by_text(warned).count() == 0
    page.evaluate("missionGenerator.setWork({ intel: 'known' })")
    assert page.get_by_text(warned).count() == 2
    assert mission.texts['told.LINES_OF_HIGHER_LEVEL.other'].replace('{n}', '2') in page.locator('.mg-panel').inner_text()
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    part = section(mission, 'Vols')
    mission.step_in('briefing', lambda: mission.press(part.get_by_role('button', name=mission.text('briefing.fine'))), 'op.correct')
    assert page.get_by_text(warned).count() == 1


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


def test_a_layer_is_for_whom_it_says(mission):
    page = mission.page
    mission.fold('briefing.f10')
    assert page.get_by_text(mission.text('f10.none')).is_visible()
    layer = {'id': 'mine', 'name': 'Plan', 'visible': True, 'source': {'kind': 'drawn', 'file': ''}, 'items': [CIRCLE], 'to': 'blue'}
    mission.ask('set_drawings', layers=[layer])
    assert mission.field('f10.mine=blue').get_attribute('aria-checked') == 'true'
    assert mission.summary('briefing.f10') == mission.text('f10.count.blue', n=1)
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    mission.step_in('briefing', lambda: mission.press(mission.field('f10.mine=all')), 'op.showDrawings')
    assert mission.field('f10.mine=all').get_attribute('aria-checked') == 'true'
    assert f10_of(given(mission)) == ['Common']


def draw_ring(page):
    """A circle, with the tools of the map."""
    if not page.locator('[data-tool=circle]').is_visible():
        page.locator('#tapmode [data-tap=draw]').click()
    page.locator('[data-tool=circle]').click()
    page.mouse.click(1000, 450)
    page.wait_for_function('missionGenerator.store.state.meta.drawings.length')


def test_with_players_on_both_sides_a_new_layer_waits_for_a_choice_and_the_end_says_it(online):
    mission = online().with_terrain().draw('TIR-1')
    page = mission.page
    where = page.evaluate("missionGenerator.store.state.meta.generator.summary.objective")
    pos = {'x': where['x'] + 40000, 'y': where['y'] + 40000}
    route = [{'pos': {'x': pos['x'] + 9000, 'y': pos['y']}}]
    mission.ask('add_flight', side='red', country='USSR', type='Mi-24P', count=1, player=True, start='air', pos=pos, route=route)
    draw_ring(page)
    [layer] = page.evaluate('missionGenerator.store.state.meta.drawings')
    assert layer['to'] is None
    page.locator('.mg-foot .mg-primary').click()
    window = page.locator('.mg-window')
    assert mission.text('finish.drawings', who=mission.texts['f10.count.nobody.one'].replace('{n}', '1')) in window.inner_text()
    window.locator('[name="finish.drawings"]').click()
    assert window.count() == 0 and mission.summary('briefing.f10') == mission.text('f10.summary.choose')
    note = page.get_by_text(mission.text('f10.choose'))
    assert note.is_visible() and page.locator('.mg-panel [aria-checked=true][name^="f10."]').count() == 0
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    mission.step(mission.field(f'f10.{layer["id"]}=red').click, 'op.showDrawings')
    assert note.count() == 0 and mission.summary('briefing.f10') == mission.text('f10.count.red', n=1)
    page.evaluate("missionGenerator.setWork({ side: 'blue' })")
    assert f10_of(give(mission).path()) == ['Red']


def test_a_layer_drawn_for_the_only_side_that_plays_is_for_it_and_the_end_says_what_it_gives_away(online):
    mission = online().with_terrain().draw('TIR-1')
    page = mission.page
    draw_ring(page)
    [layer] = page.evaluate('missionGenerator.store.state.meta.drawings')
    assert layer['to'] == 'blue'
    # a drawing that names what the players do not know, and one that DCS cannot take
    enemy = page.evaluate("missionGenerator.store.run('list_objects', { side: 'red', kind: 'group' }).items[0].name")
    text = {'id': 't', 'type': 'point', 'name': f'Vers {enemy}', 'lat': 35.2, 'lon': 36.6, 'color': '#c02020'}
    layer['items'] += [text, {'id': 'u', 'type': 'point', 'name': '', 'lat': 35.2, 'lon': 36.6, 'color': '#c02020'}]
    mission.ask('set_drawings', layers=[layer])
    page.locator('.mg-foot .mg-primary').click()
    said = page.locator('.mg-window .mg-drawn').inner_text()
    assert mission.text('f10.count.blue', n=2) in said and mission.text('told.NAME_IN_DRAWING', name=enemy) in said
    assert mission.texts['told.DRAWING_UNNAMED.one'].replace('{n}', '1') in said
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []


def test_a_copy_of_a_layer_that_came_with_a_file_stays_for_whom_the_layer_was(online):
    mission = online().with_terrain().draw('TIR-1')
    page = mission.page
    source = {'kind': 'combatflite', 'file': 'autre.cf'}
    layer = {'id': 'theirs', 'name': 'Autre', 'visible': True, 'source': source, 'items': [CIRCLE], 'to': 'red'}
    mission.ask('set_drawings', layers=[layer])
    page.locator('#tapmode [data-tap=draw]').click()
    page.locator('[data-dr=chip]').click()
    page.locator('[data-dr=copylayer]').click()
    page.wait_for_function('missionGenerator.store.state.meta.drawings.length === 2')
    draw_ring(page)
    page.wait_for_function('missionGenerator.store.state.meta.drawings[1].items.length === 2')
    assert page.evaluate('missionGenerator.store.state.meta.drawings.map(({ to }) => to)') == ['red', 'red']


def test_what_the_next_draw_leaves_far_behind_is_said_and_shown(online):
    mission = online().with_terrain().draw('TIR-1')
    page = mission.page
    far = {**CIRCLE, 'name': 'Palmyre', 'lat': 34.55, 'lon': 40.0}                    # nothing is drawn as far to the east
    layer = {'id': 'mine', 'name': 'Plan', 'visible': True, 'source': {'kind': 'drawn', 'file': ''}, 'items': [far], 'to': 'blue'}
    mission.ask('set_drawings', layers=[layer])
    mission.tab('mission')
    mission.button('order.again').click()
    said = page.locator('#toast.show')
    wanted = mission.texts['order.farDrawings.one'].replace('{n}', '1').replace('{names}', 'Palmyre')
    said.filter(has_text=wanted).wait_for()
    said.get_by_role('button', name=mission.text('order.farDrawings.show')).click()
    page.wait_for_function("RPMM.map().getBounds().contains([34.55, 40.0]) && RPMM.map().getZoom() > 8")
    mission.tab('briefing')
    mission.fold('briefing.map')
    outside = mission.texts['briefingMap.outside.one'].replace('{n}', '1').replace('{names}', 'Palmyre')
    assert outside in page.locator('.mg-panel').inner_text()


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
