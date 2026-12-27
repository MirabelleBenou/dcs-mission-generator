"""Moving, turning, drawing a route: the same gestures for the mouse and for the finger, each one step of undo."""
import math

import pytest

from editor import FIELD, SEA, TEXTS

EAST = (FIELD[0], FIELD[1] + 1200)
NORTH = (FIELD[0] + 1500, FIELD[1])


def place(thing):
    return (thing['x'], thing['y'])


def far(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def steps(editor):
    """How many times the mission can go back. What was chosen is chosen again."""
    chosen, count = editor.page.evaluate('missionGenerator.session.selection.get()'), 0
    while editor.page.evaluate('missionGenerator.store.canUndo'):
        editor.page.evaluate('missionGenerator.store.undo()')
        count += 1
    for _ in range(count):
        editor.page.evaluate('missionGenerator.store.redo()')
    editor.page.evaluate('ref => missionGenerator.session.selection.set(ref)', chosen)
    return count


def test_a_group_is_dragged_whole(editor):
    group = editor.put_tanks()
    before, count = editor.group(group), steps(editor)
    editor.drag(f'group {group}', EAST)
    after = editor.group(group)
    assert far(place(after), EAST) < 40
    shift = (after['x'] - before['x'], after['y'] - before['y'])
    for old, new in zip(before['units'], after['units']):
        assert far((old['x'] + shift[0], old['y'] + shift[1]), place(new)) < 1
    assert steps(editor) == count + 1
    editor.undo()
    assert editor.group(group) == before
    editor.redo()
    assert editor.group(group) == after


def press(key):
    return lambda editor, group: editor.button(key).click()


def drag(grip, to):
    return lambda editor, group: editor.drag(grip.format(group=group), to)


def drag_one_unit(editor, group):
    editor.look(FIELD, 16)
    unit = editor.group(group)['units'][1]
    editor.choose('unit', unit['id'])
    editor.drag(f'unit {unit["id"]}', (unit['x'], unit['y'] + 60))


def with_route(then):
    def run(editor, group):
        editor.ask('add_waypoint', groupId=group, point={'pos': {'x': NORTH[0], 'y': NORTH[1]}})
        editor.look((FIELD[0] + 700, FIELD[1]), 14)
        then(editor, group)
    return run


def remove_point(editor, group):
    editor.tap_mark('point 1')
    editor.button('choose.removePoint').click()


def add_point(editor, group):
    editor.button('choose.points').click()
    editor.tap(NORTH)


GESTURES = {
    'drag a group': drag('group {group}', EAST), 'drag a unit': drag_one_unit, 'turn': drag('heading', EAST), 'add a point': add_point,
    'drag a point': with_route(drag('point 1', (NORTH[0], NORTH[1] + 500))), 'remove a point': with_route(remove_point),
    'insert a point': with_route(lambda editor, group: editor.tap_mark('insert 0')), 'one more': press('choose.count.more'),
    'one less': press('choose.count.less'), 'copy': press('choose.duplicate'), 'delete': press('choose.delete'),
}


@pytest.mark.parametrize('name', GESTURES)
def test_every_gesture_goes_back_and_comes_again(desk, name):
    group = desk.put_tanks()
    GESTURES[name](desk, group)
    after = desk.groups()
    desk.undo()
    before = desk.groups()
    assert before != after
    desk.redo()
    assert desk.groups() == after
    desk.undo()
    assert desk.groups() == before


def test_the_end_of_a_drag_is_not_a_tap_even_on_a_slow_page(editor):
    group = editor.put_tanks()
    editor.page.evaluate("""() => {
      const slow = () => {                                      // as long as a drawing can take
        const end = performance.now() + 150;
        while (performance.now() < end);
      };
      missionGenerator.store.subscribe(() => queueMicrotask(slow));
    }""")
    editor.drag(f'group {group}', EAST, steps=2)
    editor.page.wait_for_timeout(100)
    assert editor.page.evaluate('missionGenerator.session.selection.get()?.id') == group


def test_a_group_stops_at_the_shore_and_says_why(editor):
    editor.look((FIELD[0], 4500), 12)
    group = editor.put_tanks((FIELD[0], 4600))
    x, y = editor.hold(f'group {group}')
    to_x, to_y = editor.spot(SEA)
    for i in range(1, 6):
        editor.move(x + (to_x - x) * i / 5, y + (to_y - y) * i / 5)
    assert editor.page.locator('.mg-hint').is_visible() and TEXTS['map.no.water'] in editor.page.locator('.mg-hint').inner_text()
    editor.release()
    assert not editor.page.locator('.mg-hint').is_visible() and TEXTS['map.no.water'] in editor.message()
    assert editor.group(group)['y'] > 2500                      # still on the land


def test_escape_or_a_second_finger_gives_up(editor):
    group = editor.put_tanks()
    before, count = editor.group(group), steps(editor)
    x, y = editor.hold(f'group {group}')
    editor.move(x + 60, y - 40)
    if editor.finger:
        editor._touch('touchStart', [(x + 60, y - 40), (x + 150, y + 40)])
        editor._touch('touchEnd', [])
    else:
        editor.page.keyboard.press('Escape')
        editor.release()
    assert editor.group(group) == before and steps(editor) == count


def test_from_close_a_unit_moves_and_turns_alone(editor):
    group = editor.put_tanks()
    editor.look(FIELD, 16)
    first, _, third, _ = editor.group(group)['units']
    editor.choose('unit', third['id'])
    editor.drag(f'unit {third["id"]}', (third['x'], third['y'] + 60))
    units = editor.group(group)['units']
    assert units[0] == first and far(place(units[2]), (third['x'], third['y'] + 60)) < 4
    editor.drag('heading', (third['x'], third['y'] + 160))
    units = editor.group(group)['units']
    assert units[2]['headingDeg'] == 90 and units[0]['headingDeg'] == 0


def test_the_route_stays_in_hand_while_a_unit_is_chosen(editor):
    group = editor.put_tanks()
    editor.look((FIELD[0] + 150, FIELD[1]), 16)
    editor.ask('add_waypoint', groupId=group, point={'pos': {'x': FIELD[0] + 300, 'y': FIELD[1]}})
    editor.choose('unit', editor.group(group)['units'][2]['id'])
    editor.drag('point 1', (FIELD[0] + 300, FIELD[1] + 100))
    assert far(place(editor.group(group)['route'][1]), (FIELD[0] + 300, FIELD[1] + 100)) < 4


def test_a_unit_that_is_not_chosen_takes_its_group_with_it(editor):
    group = editor.put_tanks()
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    editor.look(FIELD, 16)
    second = editor.group(group)['units'][1]
    editor.drag(f'unit {second["id"]}', (second['x'], second['y'] + 60))
    assert far(place(editor.group(group)), (FIELD[0], FIELD[1] + 60)) < 4


def test_the_handle_turns_the_group_by_five_degrees(editor):
    group = editor.put_tanks()
    editor.drag('heading', EAST)
    turned = editor.group(group)
    assert turned['headingDeg'] == 90 and all(unit['headingDeg'] == 90 for unit in turned['units'])
    assert turned['units'][1]['y'] < turned['units'][0]['y'] - 30      # the column turned with its first tank
    editor.undo()
    assert editor.group(group)['headingDeg'] == 0


def test_a_route_is_drawn_point_by_point_and_follows_the_roads(editor):
    group = editor.put_tanks()
    editor.button('choose.points').click()
    editor.tap(NORTH)
    editor.tap((NORTH[0], EAST[1]))
    route = editor.group(group)['route']
    assert [point['formation'] for point in route] == ['On Road'] * 3
    editor.button('choose.points.done').click()
    editor.tap((FIELD[0] - 1000, FIELD[1]))                    # a tap no longer draws: it lets the group go
    assert len(editor.group(group)['route']) == 3 and editor.page.locator('.mg-tool-name').count() == 0


def test_the_way_is_found_again_while_a_point_is_dragged(editor):
    group = editor.put_tanks()
    editor.ask('add_waypoint', groupId=group, point={'pos': {'x': NORTH[0], 'y': NORTH[1]}})
    editor.ask('set_road_mode', groupId=group, follow=True)
    hours = [editor.group(group)['route'][1]['etaS']]
    count = steps(editor)
    x, y = editor.hold('point 1')
    for right in (30, 60, 90):
        editor.move(x + right, y)
        hours.append(editor.group(group)['route'][1]['etaS'])   # the length of the way gives the hour
    editor.release()
    assert len(set(hours)) == 4 and steps(editor) == count + 1


def test_a_point_is_put_between_two_and_taken_away(editor):
    group = editor.put_tanks()
    editor.look((FIELD[0] + 700, FIELD[1]), 14)
    editor.ask('add_waypoint', groupId=group, point={'pos': {'x': NORTH[0], 'y': NORTH[1]}})
    editor.tap_mark('insert 0')
    route = editor.group(group)['route']
    assert len(route) == 3 and abs(route[1]['x'] - (route[0]['x'] + route[2]['x']) / 2) < 400
    editor.button('choose.removePoint').click()
    assert len(editor.group(group)['route']) == 2


def test_a_group_with_a_route_leaves_the_other_points_where_they_are(editor):
    group = editor.put_tanks()
    editor.ask('add_waypoint', groupId=group, point={'pos': {'x': NORTH[0], 'y': NORTH[1]}})
    editor.drag(f'group {group}', EAST)
    route = editor.group(group)['route']
    assert far(place(route[0]), EAST) < 40 and far(place(route[1]), NORTH) < 1


def test_a_patrol_on_the_roads_goes_back_on_them_or_says_how_far_they_are(editor):
    near = """([x, y]) => missionGenerator.terrain.roads.nearest({ x, y }, 5000)"""
    road_from = lambda point: editor.page.evaluate(near, list(place(point)))['distanceM']
    start = editor.page.evaluate(near, list(FIELD))
    turn = editor.page.evaluate(near, [start['x'] + 1500, start['y'] + 900])
    group = editor.put_tanks((start['x'], start['y']))
    editor.ask('set_route', groupId=group, followRoads=True, points=[{'pos': {'x': at['x'], 'y': at['y']}} for at in (turn, start)])
    before = editor.group(group)
    editor.look(FIELD, 13)
    editor.drag(f'group {group}', (before['x'] + 250, before['y'] - 150))
    after = editor.group(group)
    moved = far(place(before), place(after))
    assert moved > 100 and far(place(after['route'][0]), place(after['route'][2])) < 1                          # still a round
    assert road_from(after['route'][1]) < 1 < far(place(after['route'][1]), place(before['route'][1]))


def test_the_route_says_which_points_are_far_from_their_road(desk):
    start = desk.page.evaluate("([x, y]) => missionGenerator.terrain.roads.nearest({ x, y }, 5000)", list(FIELD))
    group = desk.put_tanks((start['x'], start['y']))
    places = [(x, y) for x in range(34000, 48000, 500) for y in range(500, 14000, 500)]
    lost = desk.page.evaluate("""([from, places]) => {
      const { terrain } = missionGenerator;
      return places.map(([x, y]) => ({ x, y }))
        .find(place => terrain.ground(place) === 'free' && terrain.roads.path(from, place)?.offRoadM[1] > 700);
    }""", [{'x': start['x'], 'y': start['y']}, places])
    desk.ask('set_route', groupId=group, followRoads=True, points=[{'pos': lost}])
    desk.choose('group', group)
    desk.page.evaluate("document.querySelectorAll('.mg-panel .ui-fold-head[aria-expanded=false]').forEach(head => head.click())")
    said = desk.page.locator('.mg-panel').inner_text()
    assert 'à travers champs pour rejoindre la route' in said and 'Point 1' in said


def test_the_flights_that_go_to_the_objective_follow_it_and_the_page_says_which(editor):
    objective = editor.put_tanks()
    editor.ask('set_objective', groupId=objective)
    flight = editor.ask('add_flight', side='blue', country='USA', type='F-16C_50', count=1, player=False, start='air', name='Viper',
                        pos={'x': FIELD[0] + 9000, 'y': FIELD[1]}, route=[{'pos': {'x': FIELD[0], 'y': FIELD[1]}}])['groupId']
    before, count = editor.group(flight), steps(editor)
    editor.drag(f'group {objective}', EAST)
    route = editor.group(flight)['route']
    assert far(place(route[1]), place(editor.group(objective))) < 1 and route[0] == before['route'][0]
    assert editor.message() == TEXTS['map.followed.one'].replace('{flights}', 'Viper')
    assert steps(editor) == count + 1
    editor.undo()
    assert editor.group(flight) == before


def test_a_site_in_several_groups_moves_as_one_until_the_user_says_otherwise(editor):
    editor.tool('template')
    window = editor.page.get_by_role('dialog')
    window.get_by_role('radio', name='SA-8').click()
    window.get_by_role('button', name=TEXTS['templates.place']).click()
    editor.tap(FIELD)
    before = editor.groups()
    main = before[0]['id']
    assert len(before) > 1
    editor.tool('choose')
    editor.choose('group', main)
    editor.look(FIELD, 14)
    editor.drag(f'group {main}', (FIELD[0], FIELD[1] + 400))
    after = editor.groups()
    shifts = {round(new['y'] - old['y']) for old, new in zip(before, after)}
    assert len(shifts) == 1 and shifts != {0}
    editor.button('choose.wholeSite').click()
    editor.look((after[0]['x'], after[0]['y']), 14)
    editor.drag(f'group {main}', (after[0]['x'], after[0]['y'] + 300))
    alone = editor.groups()
    assert alone[0]['y'] > after[0]['y'] + 200 and alone[1:] == after[1:]


def test_a_target_goes_from_one_bridge_to_another(editor):
    editor.look((50400, 950), 15)
    editor.ask('add_target', kind='bridge', pos={'x': 50337.6, 'y': 865.7}, headingDeg=145.6, lengthM=46, widthM=14)
    editor.drag('target 1', (50520, 1030))
    [target] = editor.targets()
    assert far(place(target), (50513.6, 1026.4)) < 1 and target['lengthM'] == 96


def test_a_flight_on_its_parking_stays_there(editor):
    editor.look((42237, 5836), 13)
    editor.ask('add_flight', side='blue', country='USA', type='UH-1H', count=1, player=True, start='parkingCold', airbaseId=21)
    [flight] = editor.groups()
    editor.drag(f'group {flight["id"]}', (41000, 7600))
    assert editor.group(flight['id']) == flight and editor.message()


def test_one_unit_more_then_one_less(editor):
    group = editor.put_tanks()
    editor.button('choose.count.more').click()
    assert len(editor.group(group)['units']) == 5
    editor.button('choose.count.less').click()
    assert len(editor.group(group)['units']) == 4


def test_a_copy_is_put_beside_and_is_the_one_that_goes(desk):
    group = desk.put_tanks()
    desk.button('choose.duplicate').click()
    assert len(desk.groups()) == 2
    desk.button('choose.delete').click()
    assert [item['id'] for item in desk.groups()] == [group]


def test_a_gesture_leaves_the_map_where_it_is_and_the_ground_moves_it(editor):
    group = editor.put_tanks()
    centre = lambda: editor.page.evaluate('[RPMM.map().getCenter().lat, RPMM.map().getCenter().lng]')
    before = centre()
    editor.drag(f'group {group}', EAST)
    assert centre() == before
    x, y = editor.spot(FIELD)
    editor.press(x, y)
    editor.move(x + 40, y)
    editor.move(x + 80, y)
    editor.release()
    assert centre() != before
