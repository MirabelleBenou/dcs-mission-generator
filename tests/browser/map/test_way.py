"""What the map says to a hand that moves something: how far it goes, and why a group on a route does not turn."""
import math
import re

import pytest

from editor import FIELD, SEA, TEXTS

NORTH = (FIELD[0] + 1500, FIELD[1])
HINT = '.mg-hint'


def slide(editor, grip, to, steps=4):
    """Holds a mark, and stops with the hand over a place, still down. Gives where the hand is."""
    x, y = editor.hold(grip)
    to_x, to_y = editor.spot(to)
    for i in range(1, steps + 1):
        editor.move(x + (to_x - x) * i / steps, y + (to_y - y) * i / steps)
    return to_x, to_y


def way(text):
    """« 1,2 km au 090° », as metres and degrees."""
    number, unit, heading = re.fullmatch(r'([\d,]+)\s(k?m) au (\d{3})°', text).groups()
    return float(number.replace(',', '.')) * (1000 if unit == 'km' else 1), int(heading)


def with_point(editor):
    group = editor.put_tanks()
    editor.ask('add_waypoint', groupId=group, point={'pos': {'x': NORTH[0], 'y': NORTH[1]}})
    editor.look((FIELD[0] + 700, FIELD[1]), 13)
    return group


def one_unit(editor):
    group = editor.put_tanks()
    editor.look(FIELD, 16)
    unit = editor.group(group)['units'][2]
    editor.choose('unit', unit['id'])
    return f'unit {unit["id"]}', (unit['x'], unit['y'] + 60)


def a_target(editor):
    editor.ask('add_target', kind='free', pos={'x': FIELD[0], 'y': FIELD[1]}, headingDeg=0, lengthM=30, widthM=30)
    return 'target 1', (FIELD[0], FIELD[1] + 1000)


def two_groups(editor):
    groups = [editor.put_tanks((FIELD[0], FIELD[1] + i * 800)) for i in range(2)]
    editor.page.evaluate('ids => missionGenerator.session.many.set(ids)', groups)
    return f'group {groups[0]}', (FIELD[0], FIELD[1] + 1000)


THINGS = {
    'a group': (lambda editor: (f'group {editor.put_tanks()}', (FIELD[0], FIELD[1] + 1000)), 1000),
    'a point': (lambda editor: with_point(editor) and ('point 1', (NORTH[0], NORTH[1] + 1000)), 1000),
    'a unit': (one_unit, 60), 'a target': (a_target, 1000), 'several groups': (two_groups, 1000),
}


@pytest.mark.parametrize('name', THINGS)
def test_a_hand_that_slides_says_how_far_and_where_to(editor, name):
    prepare, metres = THINGS[name]
    grip, to = prepare(editor)
    x, y = slide(editor, grip, to)
    hint = editor.page.locator(HINT)
    said, heading = way(hint.inner_text())
    assert abs(said - metres) <= max(metres * 0.05, 5) and abs(heading - 90) <= 3
    assert 'mg-no' not in hint.get_attribute('class')
    box = hint.bounding_box()
    above = y - (box['y'] + box['height'])
    if editor.finger:                                       # a finger hides more than a point
        assert 40 <= above <= 80 and box['x'] <= x <= box['x'] + box['width']
    else:
        assert 0 < above <= 40 and 0 < box['x'] - x <= 40
    editor.release()
    assert not hint.is_visible()


def test_the_words_stay_on_the_map_at_its_edges(editor):
    group, frame = editor.put_tanks(), editor.page.locator('#map').bounding_box()
    x, y = editor.hold(f'group {group}')
    for to_x, to_y in ((frame['x'] + frame['width'] - 4, y), (x, frame['y'] + 4), (frame['x'] + 4, y)):
        editor.move(to_x, to_y)
        box = editor.page.locator(HINT).bounding_box()
        assert box['x'] >= frame['x'] and box['x'] + box['width'] <= frame['x'] + frame['width'] and box['y'] >= frame['y']
    editor.release()


def test_where_it_cannot_go_the_reason_comes_first(editor):
    editor.look((FIELD[0], 4500), 12)
    group = editor.put_tanks((FIELD[0], 4600))
    slide(editor, f'group {group}', SEA)
    hint = editor.page.locator(HINT)
    assert hint.inner_text() == TEXTS['map.no.water'] and 'mg-no' in hint.get_attribute('class')
    editor.release()


def test_what_turns_says_no_distance(editor):
    editor.put_tanks()
    slide(editor, 'heading', (FIELD[0], FIELD[1] + 1200))
    assert not editor.page.locator(HINT).is_visible()
    editor.release()


def test_miles_when_the_display_menu_says_so(desk):
    group = desk.put_tanks()
    desk.page.locator('#btn-display').click()
    desk.page.get_by_role('radio', name='NM').click()
    desk.page.keyboard.press('Escape')
    slide(desk, f'group {group}', (FIELD[0], FIELD[1] + 1852))
    assert re.fullmatch(r'1,0\sNM au 0(89|90|91)°', desk.page.locator(HINT).inner_text())
    desk.release()


def test_a_group_on_a_route_says_where_its_heading_comes_from_and_how_to_change_it(editor):
    group = editor.put_tanks()
    words = editor.page.locator('.mg-tool-text')
    assert TEXTS['choose.onRoute'] not in words.inner_text() and editor.mark('heading').count() == 1
    editor.ask('add_waypoint', groupId=group, point={'pos': {'x': NORTH[0], 'y': NORTH[1]}})
    editor.look((FIELD[0] + 700, FIELD[1]), 13)
    assert TEXTS['choose.onRoute'] in words.inner_text() and editor.mark('heading').count() == 0
    before = editor.group(group)['headingDeg']
    editor.drag('point 1', (FIELD[0] + 700, FIELD[1] + 1000))                       # what the words say to do
    after = editor.group(group)['headingDeg']
    assert before == 0 and abs(after - math.degrees(math.atan2(1000, 700))) < 5
    editor.choose('unit', editor.group(group)['units'][1]['id'])
    assert words.inner_text() == TEXTS['choose.unit.onRoute']


def test_while_points_are_drawn_the_bar_only_speaks_of_them(desk):
    with_point(desk)
    desk.button('choose.points').click()
    assert desk.page.locator('.mg-tool-text').inner_text() == TEXTS['choose.addPoints']


def test_a_flight_that_goes_straight_to_a_base_is_not_told_to_drag_a_point_that_is_tied(desk):
    desk.ask('add_flight', side='blue', country='USA', type='UH-1H', count=1, player=True, start='air',
             pos={'x': FIELD[0], 'y': FIELD[1]}, route=[{'pos': {'x': 42237, 'y': 5836}, 'type': 'land', 'airbaseId': 21}])
    desk.choose('group', desk.groups()[0]['id'])
    said = desk.page.locator('.mg-tool-text').inner_text()
    assert TEXTS['choose.onRoute.tied'] in said and TEXTS['choose.onRoute'] not in said
