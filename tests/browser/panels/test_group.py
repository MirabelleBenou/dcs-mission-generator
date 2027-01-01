"""The settings of what is chosen: each gesture is one operation and one step of undo, and what is refused says why where it was asked."""
import pytest

from user import open_miz

TANKS = {'side': 'red', 'country': 'USSR', 'name': 'Chars', 'pos': {'x': 40400, 'y': 7600}, 'units': [{'type': 'T-55', 'count': 3}],
         'route': [{'pos': {'x': x, 'y': y}} for x, y in ((40400, 7600), (41400, 8600), (40400, 10600))]}


@pytest.fixture
def tanks(online):
    """Three tanks with a route, chosen in edit mode; `mission.id` is their group."""
    return chosen_tanks(online(), **TANKS)


@pytest.fixture
def parked(online):
    """The same tanks, without a route."""
    return chosen_tanks(online(), **{**TANKS, 'route': []})


def chosen_tanks(mission, **given):
    mission.start('blank')
    mission.id = mission.ask('add_group', **given)['groupId']
    mission.select('group', mission.id)
    mission.tab('mission')
    mission.unfold()
    return mission


def click(mission, name):
    mission.page.locator(f'.mg-panel [name="{name}"]').click()


def test_the_name(tanks):
    tanks.step(lambda: tanks.fill('group.name', 'Alpha <b>'), 'op.rename')
    assert tanks.group(tanks.id)['name'] == 'Alpha <b>'
    tanks.ask('add_group', **{**TANKS, 'name': 'Pris'})
    tanks.fill('group.name', 'Pris')
    field = tanks.field('group.name')
    assert field.input_value() == 'Pris' and field.get_attribute('aria-invalid') == 'true'
    assert 'Pris' in tanks.page.locator('.mg-back [role=alert]').inner_text()
    assert tanks.group(tanks.id)['name'] == 'Alpha <b>'


def test_the_number_and_the_place_of_the_units(tanks):
    tanks.step(lambda: tanks.fill('group.count', 5), 'op.addUnit')
    assert [unit['type'] for unit in tanks.group(tanks.id)['units']] == ['T-55'] * 5
    tanks.step(lambda: tanks.fill('group.count', 2), 'op.removeUnit')
    tanks.step(lambda: click(tanks, 'layout.wedge'), 'op.arrange')
    tanks.step(lambda: tanks.fill('group.spacing', 80), 'op.arrange')
    group = tanks.group(tanks.id)
    assert (len(group['units']), group['meta']['formation'], group['meta']['spacingM']) == (2, 'wedge', 80)
    tanks.choose('units.type', 'BMP-2')
    tanks.step(lambda: click(tanks, 'units.add'), 'op.addUnit')
    assert tanks.group(tanks.id)['units'][-1]['type'] == 'BMP-2'


def test_the_heading_by_number_by_arrow_and_by_key(parked):
    tanks = parked.with_terrain()                 # once it is there, nothing writes the card again between two looks at the arrow
    page, heading = tanks.page, lambda: tanks.group(tanks.id)['units'][0]['headingDeg']
    tanks.step(lambda: tanks.fill('group.heading', 90), 'op.turn')
    assert heading() == pytest.approx(90, abs=.1)
    dial = tanks.field('group.dial')
    box = dial.bounding_box()
    middle, top = box['x'] + box['width'] / 2, box['y']

    def drag():
        page.mouse.move(box['x'] + box['width'] - 4, box['y'] + box['height'] / 2)
        page.mouse.down()
        page.mouse.move(middle, top + box['height'] - 2, steps=4)
        page.mouse.up()
    tanks.step(drag, 'op.turn')
    assert heading() == pytest.approx(180, abs=6)
    tanks.field('group.dial').focus()
    page.keyboard.press('ArrowRight')
    assert heading() > 180


def test_the_arrow_stays_in_the_hand_that_turns_it_when_the_terrain_comes(parked):
    tanks = parked.with_terrain()
    page, dial = tanks.page, tanks.field('group.dial')
    box = dial.bounding_box()
    right, bottom = box['x'] + box['width'] - 4, box['y'] + box['height'] - 2
    page.mouse.move(right, box['y'] + box['height'] / 2)
    page.mouse.down()
    page.mouse.move(right, bottom)
    page.evaluate('missionGenerator.setTerrain(missionGenerator.terrain)')       # as when it has just been read
    page.mouse.move(box['x'] + box['width'] / 2, bottom, steps=4)
    page.mouse.up()
    assert tanks.group(tanks.id)['units'][0]['headingDeg'] == pytest.approx(180, abs=6)


def test_the_route(tanks):
    speeds = lambda: [round(point['speedKmh']) for point in tanks.group(tanks.id)['route']]
    tanks.step(lambda: tanks.choose('point.1.pace', 'Vee'), 'op.pace')
    assert tanks.group(tanks.id)['route'][1]['formation'] == 'Vee'
    tanks.step(lambda: tanks.fill('point.1.speed', 25), 'op.speed')
    assert speeds()[1] == 25
    tanks.fill('point.1.speed', 0)
    assert tanks.page.locator('.mg-leg [role=alert]:visible').count() == 1 and speeds()[1] == 25
    points = len(speeds())
    tanks.step(lambda: tanks.in_panel('route.remove', name=tanks.text('route.point', index=2)).click(), 'op.deletePoint')
    assert len(speeds()) == points - 1
    click(tanks, 'route.add')
    assert tanks.page.evaluate('missionGenerator.session.tool.get().options.addPoints') is True


def test_the_attributes(tanks):
    tanks.step(lambda: tanks.choose('orders.alarm', '2'), 'op.orders')
    tanks.step(lambda: tanks.choose('orders.roe', '4'), 'op.orders')
    for name in ('late', 'hidden', 'disperse', 'immortal', 'invisible'):
        box = tanks.field(f'orders.{name}')
        tanks.step(lambda box=box: box.set_checked(not box.is_checked()), 'op.orders')
    group = tanks.group(tanks.id)
    orders = group['orders']
    assert (orders['alarm'], orders['roe'], orders['immortal'], orders['invisible']) == (2, 4, True, True) and orders['dispersalS'] > 0
    assert group['lateActivation'] and group['hidden']


def test_a_unit_alone(parked):
    tanks = parked
    unit = tanks.group(tanks.id)['units'][1]['id']
    click(tanks, f'unit.{unit}')
    assert tanks.chosen()['kind'] == 'unit'
    tanks.step(lambda: tanks.choose('unit.type', 'T-72B'), 'op.type')
    tanks.step(lambda: tanks.choose('unit.skill', 'Excellent'), 'op.skill')
    tanks.step(lambda: tanks.fill('unit.heading', 45), 'op.turn')
    first, second, _third = tanks.group(tanks.id)['units']
    assert (second['type'], second['skill'], round(second['headingDeg'])) == ('T-72B', 'Excellent', 45) and first['type'] == 'T-55'
    tanks.step(lambda: tanks.in_panel('units.remove').click(), 'op.delete')
    assert len(tanks.group(tanks.id)['units']) == 2


def test_the_side_and_the_country(tanks):
    tanks.step(lambda: tanks.choose('group.country', 'Syria'), 'op.side')
    assert tanks.group(tanks.id)['country'] == 'Syria'
    tanks.step(lambda: click(tanks, 'group.side=blue'), 'op.side')
    group = tanks.group(tanks.id)
    assert group['side'] == 'blue' and tanks.field('group.country').input_value() == group['country']


def test_a_copy_an_objective_and_what_is_taken_away(tanks):
    tanks.step(lambda: tanks.in_panel('group.duplicate').click(), 'op.duplicate')
    copy = next(item['id'] for item in tanks.ask('list_objects', kind='group')['items'] if item['id'] != tanks.id)
    assert tanks.group(copy)['name'] == 'Chars-1'
    tanks.select('group', copy)
    tanks.step(lambda: click(tanks, 'group.objective'), 'op.objective')
    assert tanks.page.evaluate('missionGenerator.store.state.meta.objective.group') == copy
    tanks.step(lambda: tanks.in_panel('group.delete').click(), 'op.delete')
    assert tanks.chosen() is None and tanks.page.evaluate('missionGenerator.store.state.meta.objective') is None


def test_what_something_else_names_is_not_taken_away_without_asking(online, small_miz):
    mission = online()
    open_miz(mission, small_miz())
    mission.edit()
    named = next(item for item in mission.ask('list_objects', kind='group', limit=200)['items']
                 if any(ref['breaks'] for ref in mission.ask('find_references', ref={'kind': 'group', 'id': item['id']})['references']))
    count = lambda: mission.ask('list_objects', kind='group', limit=200)['total']
    before, page = count(), mission.page
    mission.select('group', named['id'])
    mission.in_panel('group.delete').click()
    window = page.locator('#ui-confirm')
    window.get_by_role('button', name='Annuler', exact=True).click()
    assert count() == before
    mission.in_panel('group.delete').click()
    window.get_by_role('button', name=mission.text('delete.named.verb'), exact=True).click()
    page.wait_for_function('missionGenerator.store.canUndo')
    assert count() == before - 1


def test_a_group_of_the_file_goes_back_to_what_it_was(online, small_miz):
    mission = online()
    open_miz(mission, small_miz())
    first = next(item for item in mission.ask('list_objects', kind='group', limit=200)['items'] if item['category'] == 'vehicle')
    mission.select('group', first['id'])
    mission.edit()
    was, restore = mission.group(first['id']), mission.in_panel('group.restore')
    assert restore.count() == 0
    mission.fill('group.name', 'Changé')
    mission.unfold()
    mission.fill('group.count', 6)
    mission.step(lambda: restore.click(), 'op.restore')
    assert mission.group(first['id']) == was and restore.count() == 0
