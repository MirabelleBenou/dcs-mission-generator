"""The six tools, with a mouse and with a finger: each tap is one operation, one step of undo, and a refusal says why."""
import pytest

from editor import FIELD, SEA, TEXTS

AIRFIELD = (42237, 5836)
BRIDGE = (50337, 865)


def near(a, b, metres):
    return abs(a[0] - b[0]) <= metres and abs(a[1] - b[1]) <= metres


def undo_and_redo(editor):
    """What was put goes away and comes back."""
    count = len(editor.groups())
    editor.undo()
    assert len(editor.groups()) < count
    editor.redo()
    assert len(editor.groups()) == count


def test_a_unit(editor):
    editor.tool('unit')
    editor.tap(FIELD)
    [group] = editor.groups()
    assert near((group['x'], group['y']), FIELD, 30)
    assert (group['side'], len(group['units']), group['units'][0]['type']) == ('red', 4, 'T-72B')
    assert editor.mark(f'group {group["id"]}').get_attribute('class').count('mg-on') == 1        # what was put is chosen
    undo_and_redo(editor)


def test_the_choices_of_the_bar_are_those_of_the_group(desk):
    desk.tool('unit')
    options = desk.page.locator('.mg-tool-options')
    options.get_by_role('radio', name=TEXTS['side.blue']).click()
    options.get_by_role('button', name=TEXTS['kit.more'].replace('{label}', TEXTS['tool.unit.count'])).click()
    options.get_by_role('button', name=TEXTS['tool.unit.layout']).click()
    desk.page.get_by_role('option', name=TEXTS['layout.wedge']).click()
    desk.tap(FIELD)
    [group] = desk.groups()
    assert (group['side'], len(group['units']), group['meta']['formation']) == ('blue', 5, 'wedge')


def test_a_unit_does_not_stand_in_the_sea(editor):
    editor.look(SEA, 13)
    editor.tool('unit')
    editor.tap(SEA)
    assert editor.groups() == [] and editor.message()


def test_a_building(editor):
    editor.tool('building')
    editor.tap(FIELD)
    [group] = editor.groups()
    assert group['category'] == 'static' and near((group['x'], group['y']), FIELD, 30)
    undo_and_redo(editor)


def test_a_template(editor):
    editor.tool('template')
    window = editor.page.get_by_role('dialog')                  # there is nothing to put before one is chosen
    window.get_by_role('radio', name='SA-8').click()
    window.get_by_role('radio', name=TEXTS['level.easy']).click()
    assert window.locator('.mg-plan path').count() > 1
    window.get_by_role('button', name=TEXTS['templates.place']).click()
    editor.tap(FIELD)
    placed = editor.groups()
    assert {(group['meta']['template'], group['meta']['level']) for group in placed} == {('east-sa8', 'easy')}
    editor.undo()
    assert editor.groups() == []                                 # however many groups it has, it is one step
    editor.redo()
    assert editor.groups() == placed


def test_the_button_of_the_templates_is_always_in_sight_and_one_thing_scrolls(editor):
    editor.tool('template')
    window = editor.page.get_by_role('dialog')
    place = window.get_by_role('button', name=TEXTS['templates.place'])
    scrolling = """window => [...window.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 1
      && /auto|scroll/.test(getComputedStyle(e).overflowY)).map(e => e.className)"""
    if editor.page.viewport_size['width'] < 720:
        assert window.evaluate(scrolling) == ['mg-window-body']
    for radio in ('SA-10', 'SA-8'):
        window.get_by_role('radio', name=radio).click()
        box, panel = place.bounding_box(), window.locator('.ui-panel').bounding_box()
        assert box['y'] >= panel['y'] and box['y'] + box['height'] <= panel['y'] + panel['height']


def test_a_target_that_is_on_the_map_already(editor):
    editor.tool('target')
    editor.look(BRIDGE, 13)
    editor.tap((BRIDGE[0] + 60, BRIDGE[1] + 60))
    [target] = editor.targets()
    assert target['kind'] == 'bridge' and near((target['x'], target['y']), BRIDGE, 5) and editor.groups() == []
    assert editor.page.evaluate('missionGenerator.store.state.meta.objective') == {'target': target['id']}
    editor.tap(BRIDGE)
    assert len(editor.targets()) == 1                            # the same one is not marked twice
    editor.undo()
    assert editor.targets() == []
    editor.redo()
    assert editor.targets() == [target]


def test_a_runway_and_a_place_without_one(editor):
    editor.tool('target')
    editor.page.locator('.mg-tool-options').get_by_role('radio', name=TEXTS['target.runway']).click()
    editor.look(AIRFIELD, 12)
    editor.tap(AIRFIELD)
    [target] = editor.targets()
    assert target['kind'] == 'runway' and target['lengthM'] > 2000 and target['airfieldId'] == 21
    editor.look((31000, 14000), 13)
    editor.tap((31000, 14000))
    assert len(editor.targets()) == 1 and editor.message() == TEXTS['tool.target.none.runway'].replace('{distance}', '4 km')


def test_a_flight_on_a_parking_then_its_route(editor):
    editor.look(AIRFIELD, 11)
    editor.tool('flight')
    editor.tap(AIRFIELD)
    [flight] = editor.groups()
    assert flight['players'] == 2 and flight['route'][0]['airbaseId'] == 21 and all(unit['stand'] for unit in flight['units'])
    editor.button('choose.points').click()
    editor.look((36000, 12000), 11)                            # both places above the bar
    for place in ((40000, 12000), (34000, 12000)):
        editor.tap(place)
    flight = editor.group(flight['id'])
    assert len(flight['route']) == 3 and near((flight['route'][2]['x'], flight['route'][2]['y']), (34000, 12000), 80)


@pytest.mark.parametrize('zoom', [11, 15])
def test_with_the_flight_tool_a_base_takes_another_flight_and_the_tool_that_chooses_takes_the_flight(editor, zoom):
    editor.ask('add_flight', side='blue', country='USA', type='UH-1H', count=1, player=True, start='parkingCold', airbaseId=21)
    [first] = editor.groups()
    on_it = (first['x'], first['y'])
    editor.look(on_it, zoom)
    editor.tool('flight')
    editor.button('tool.inARow').click()
    for count in (2, 3):
        editor.tap(on_it)
        assert len(editor.groups()) == count and editor.tool_in_hand() == 'flight'
        editor.page.wait_for_timeout(700)                         # a tap in the same place, later
    flights = editor.groups()
    assert {flight['route'][0]['airbaseId'] for flight in flights} == {21}
    stands = [unit['stand'] for flight in flights for unit in flight['units']]
    assert len(set(stands)) == len(stands)
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    editor.tool('choose')
    editor.look(on_it, 17)                                        # from close, each stands by itself
    editor.tap(on_it)
    assert editor.chosen()[:2] == ('group', first['id']) and len(editor.groups()) == 3


def test_a_flight_in_the_air_asks_where_it_goes(editor):
    editor.look((34000, 12000), 11)
    editor.tool('flight')
    editor.tap((32000, 12000))
    assert editor.groups() == [] and editor.page.locator('.mg-handle').count() == 1       # its start is shown
    editor.tap((36000, 14000))
    [flight] = editor.groups()
    assert len(flight['route']) == 2 and flight['route'][0]['airbaseId'] is None and flight['route'][0]['altM'] > 0
    undo_and_redo(editor)
