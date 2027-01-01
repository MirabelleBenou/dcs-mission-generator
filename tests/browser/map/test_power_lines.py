"""The power lines of the map: drawn and hidden from the Display menu, in the profile of a flight, and said by the checks."""
import pytest

from editor import FIELD, TEXTS

# across the field, from south to north, with a pylon every 300 m; then a bend, and no pylon that is known
LINE = [[FIELD[0] - 1500 + 300 * i, FIELD[1] + 2000, 0] for i in range(11)] + [[FIELD[0] + 9000, FIELD[1] + 9000]]
SHOWN = '.mg-power-line'
ROW = '#dsp-panel [data-k=powerLines]'


def strung(editor, lines=(LINE,)):
    """The same terrain, now that its lines are known."""
    editor.page.evaluate('''async lines => {
      missionGenerator.setTerrain(await withPowerLines(missionGenerator.store.terrain, lines));
    }''', list(lines))


def row(editor):
    editor.page.locator('#btn-display').click()
    line = editor.page.locator(ROW)
    line.scroll_into_view_if_needed()
    return line


def flight(editor, alt):
    return editor.ask('add_flight', side='blue', country='USA', type='UH-1H', count=1, player=True, start='air', name='Dodge',
                      pos={'x': FIELD[0], 'y': FIELD[1]},
                      route=[{'pos': {'x': FIELD[0], 'y': FIELD[1] + 4000}, 'altM': alt, 'altRef': 'AGL'}])['groupId']


def test_the_lines_are_on_the_map_and_the_menu_hides_them(editor):
    page = editor.page
    assert page.locator(SHOWN).count() == 0
    line = row(editor)
    assert line.get_attribute('aria-disabled') == 'true' and line.get_attribute('title') == TEXTS['check.notLooked.noLines']
    page.keyboard.press('Escape')

    strung(editor)
    editor.look((FIELD[0], FIELD[1] + 1500), 14)
    page.locator(SHOWN).first.wait_for(state='attached')
    assert page.locator('.mg-pylon').count() > 3
    editor.look((FIELD[0], FIELD[1] + 1500), 11)
    page.wait_for_function("!document.querySelector('.mg-pylon')")
    assert page.locator(SHOWN).count() == 1, 'from afar the line alone'

    line = row(editor)
    assert line.inner_text().strip().lower() == TEXTS['display.powerLines'].lower()
    assert line.get_attribute('aria-checked') == 'true'
    line.click()
    page.wait_for_function(f"!document.querySelector('{SHOWN}')")
    assert line.get_attribute('aria-checked') == 'false'
    line.click()
    page.locator(SHOWN).first.wait_for(state='attached')
    page.keyboard.press('Escape')


def test_the_profile_has_a_pylon_where_the_route_passes_a_line_and_the_check_says_when_it_is_low(desk):
    strung(desk)
    group = flight(desk, 30)
    found = desk.page.evaluate("missionGenerator.store.run('check_mission', {}).findings")
    said = next(one for one in found if one['code'] == 'POWER_LINES')
    assert said['params']['found'] == [{'why': 'low', 'name': 'Dodge', 'from': 0, 'to': 1, 'heightM': 30}]
    desk.choose('group', group)
    desk.page.locator('#btn-display').click()
    desk.page.locator('#dsp-panel [data-k=profile]').click()
    desk.page.keyboard.press('Escape')
    low = desk.page.locator('#rp-prof .mg-prof-wire.mg-low')
    low.wait_for(state='attached')
    assert low.count() == 1
    for index in (0, 1):
        desk.ask('set_waypoint', groupId=group, index=index, altM=100)
    desk.page.wait_for_function("!document.querySelector('#rp-prof .mg-low')")
    assert desk.page.locator('#rp-prof .mg-prof-wire').count() == 1


@pytest.mark.parametrize('distance', [100, 400])
def test_a_pad_beside_a_line_is_said(desk, distance):
    strung(desk)
    desk.ask('add_farp', side='blue', country='USA', kind='singlePad', pos={'x': FIELD[0], 'y': FIELD[1] + 2000 - distance})
    text = desk.page.locator('.mg-checks').inner_text()
    assert ('une ligne électrique passe à 100 m' in text) == (distance == 100), text
