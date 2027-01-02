"""By hand, a thing goes where it is put: on an airfield without a word, in a village or a wood with a word and another place."""
import math

import pytest

from editor import TEXTS

GRASS, RUNWAY = (42236, 6050), (42236.6, 5836.2)                 # both of an airfield, beside and on its runway 17L-35R
VILLAGE, WOOD = (37600, 3700), (39700, 8500)
FROM_FREE = {'airfield': ((41000, 6300), (41000, 5800)), 'forest': ((39700, 8100), (39700, 8700))}
OFFER = '.mg-offer-mark[data-grip="offer"]'


def far(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def place(thing):
    return (thing['x'], thing['y'])


def ground(editor, at):
    return editor.page.evaluate('([x, y]) => missionGenerator.terrain.ground({ x, y })', list(at))


def findings(editor):
    return [found['code'] for found in editor.ask('check_mission')['findings']]


def one_tank(editor):
    editor.page.evaluate("missionGenerator.session.tool.set('unit', { kept: { vehicle: { count: 1, layout: 'column' } } })")


@pytest.mark.parametrize('at', [GRASS, RUNWAY], ids=['grass', 'runway'])
def test_on_an_airfield_four_tanks_go_where_the_finger_is_and_nothing_is_said_of_it(editor, at):
    editor.look(at, 18)
    editor.tool('unit')
    editor.tap(at)
    [group] = editor.groups()
    assert ground(editor, at) == 'airfield' and len(group['units']) == 4 and far(place(group['units'][0]), at) < 1
    assert editor.message() == TEXTS['tool.placed'] and editor.page.locator(OFFER).count() == 0
    assert 'BAD_GROUND' not in findings(editor)


@pytest.mark.parametrize('at, why', [(VILLAGE, 'town'), (WOOD, 'forest')], ids=['village', 'wood'])
def test_in_a_village_or_a_wood_it_is_there_with_a_word_and_one_touch_takes_the_place_offered(editor, at, why):
    editor.look(at, 18)
    one_tank(editor)
    editor.tap(at)
    [group] = editor.groups()
    warning = TEXTS[f'check.BAD_GROUND.{why}'].replace('{type}', 'T-72B')
    assert ground(editor, at) == why and far(place(group), at) < 1
    assert editor.message().startswith(f"{TEXTS['tool.placed']} ⚠ {warning}")
    assert editor.chosen() == ('group', group['id'], False)
    offered = editor.page.evaluate('missionGenerator.session.offer.get().to')
    editor.tap_mark('offer')
    [moved] = editor.groups()
    assert far(place(moved), place(offered)) < 1 and ground(editor, place(moved)) == 'free'
    editor.undo()
    assert editor.groups() == [] and not editor.page.evaluate('missionGenerator.store.canUndo')


@pytest.mark.parametrize('on', ['forest', 'airfield'])
def test_a_dragged_group_follows_the_hand_onto_such_ground_and_stays_there(editor, on):
    start, end = FROM_FREE[on]
    editor.look(end, 14)
    group = editor.put_tanks(start, 1)
    x, y = editor.hold(f'group {group}')
    to_x, to_y = editor.spot(end)
    for step in range(1, 7):
        editor.move(x + (to_x - x) * step / 6, y + (to_y - y) * step / 6)
        box = editor.mark(f'group {group}').bounding_box()
        assert math.hypot(box['x'] + box['width'] / 2 - x - (to_x - x) * step / 6,
                          box['y'] + box['height'] / 2 - y - (to_y - y) * step / 6) < 3, 'under the hand all along'
    editor.release()
    there = place(editor.group(group))
    assert ground(editor, there) == on and far(there, end) < 30
    assert (TEXTS['check.BAD_GROUND.forest'].split('{type}')[1] in editor.message()) is (on == 'forest')
    assert ('BAD_GROUND' in findings(editor)) is (on == 'forest')
