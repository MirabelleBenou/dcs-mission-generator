"""A place that is refused, or whose ground is unusual, is not the end of it: the closest free one is a touch away."""
import math

import pytest

from editor import FIELD, TEXTS

TOWN = (37600, 3700)
FAR_AT_SEA = (40400, -2000)
OFFER = '.mg-offer-mark[data-grip="offer"]'


def far(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def place(thing):
    return (thing['x'], thing['y'])


def ground(editor, at):
    return editor.page.evaluate('([x, y]) => missionGenerator.terrain.ground({ x, y })', list(at))


def off_the_road(editor, at):
    return editor.page.evaluate('([x, y]) => missionGenerator.terrain.roads.nearest({ x, y })?.distanceM', list(at))


def steps_back(editor):
    """How many steps the mission can go back; it ends where it began."""
    count = 0
    while editor.page.evaluate('missionGenerator.store.canUndo'):
        editor.undo()
        count += 1
    return count


def take_convoy(editor, **options):
    editor.page.evaluate("options => missionGenerator.session.tool.set('template', options)",
                         {'template': 'east-convoy', 'side': 'red', 'level': 'normal', 'layout': 'A', **options})


def refuse(editor, at, why):
    editor.look(at, 13)
    editor.tap(at)
    assert editor.groups() == [] and editor.message().startswith(TEXTS[why])


def warned(editor, why='check.BAD_GROUND.town'):
    """Does the message say that it is there, and what is unusual about its ground?"""
    said = editor.message()
    return said.startswith(f"{TEXTS['tool.placed']} ⚠ ") and TEXTS[why].split('{type}')[1] in said


def put_wrong(editor, at=TOWN):
    """Puts something in a town: it is there, and the message says so."""
    before = len(editor.groups())
    editor.look(at, 13)
    editor.tap(at)
    assert len(editor.groups()) == before + 1 and warned(editor)


def test_a_convoy_on_a_town_is_offered_the_closest_road_and_one_touch_puts_it_there(editor):
    take_convoy(editor)
    put_wrong(editor)
    offered = editor.page.evaluate('missionGenerator.session.offer.get().to')
    mark = editor.page.locator(OFFER)
    way = mark.inner_text()
    assert 'km au' in way and way in editor.message() and way in mark.get_attribute('aria-label')
    assert TEXTS['offer.onRoad'].split('{way}')[0] in editor.message()
    editor.tap_mark('offer')
    [group] = editor.groups()
    assert far(place(group), place(offered)) < 1 and far(place(group), TOWN) <= 3000
    for unit in group['units']:                             # one behind the other on the road, out of the town
        assert ground(editor, place(unit)) == 'free' and off_the_road(editor, place(unit)) < 2
    assert editor.chosen() == ('group', group['id'], False) and editor.page.locator(OFFER).count() == 0
    assert editor.message() == TEXTS['tool.placed'] and steps_back(editor) == 1


def test_the_message_has_the_same_place(editor):
    editor.tool('unit')
    put_wrong(editor)
    offered = editor.page.evaluate('missionGenerator.session.offer.get().to')
    editor.page.locator('#toast').get_by_role('button', name=TEXTS['offer.take']).click()
    [group] = editor.groups()
    assert far(place(group), place(offered)) < 1 and ground(editor, place(group)) == 'free'


def test_the_mark_is_never_under_the_bar_nor_under_the_message(editor):
    editor.tool('unit')
    editor.look(TOWN, 13)
    down = editor.page.locator('.mg-tools').bounding_box()['y'] - 40 - editor.spot(TOWN)[1]      # the finger just above the bar
    editor.page.evaluate('down => RPMM.map().panBy([0, -down], { animate: false })', down)
    editor.tap(TOWN)
    assert warned(editor)
    editor.page.wait_for_timeout(400)
    mark, toast = editor.page.locator(OFFER).bounding_box(), editor.page.locator('#toast').bounding_box()
    assert mark['y'] + mark['height'] <= toast['y']
    editor.tap_mark('offer')
    assert len(editor.groups()) == 1


@pytest.mark.parametrize('tool', ['building', 'unit'])
def test_in_a_row_the_tool_stays_and_the_next_one_goes_elsewhere(desk, tool):
    desk.tool(tool)
    desk.button('tool.inARow').click()
    put_wrong(desk)
    desk.tap_mark('offer')
    [first] = desk.groups()
    assert desk.tool_in_hand() == tool
    desk.look(TOWN, 13)
    desk.tap(TOWN)
    desk.tap_mark('offer')
    second = desk.groups()[1]
    assert far(place(first), place(second)) >= 60


def test_nothing_is_offered_when_nothing_is_near(editor):
    editor.tool('unit')
    refuse(editor, FAR_AT_SEA, 'refusal.BAD_GROUND.water')
    assert editor.message() == TEXTS['refusal.BAD_GROUND.water'] and editor.page.locator(OFFER).count() == 0


def test_the_offer_goes_away_with_escape_another_tool_or_another_tap(desk):
    offered = desk.page.locator(OFFER)
    for leave in (lambda: desk.page.keyboard.press('Escape'), lambda: desk.tool('building'), lambda: desk.tap(FAR_AT_SEA)):
        desk.tool('unit')
        desk.look(TOWN, 13)
        desk.tap(TOWN)
        assert offered.count() == 1
        leave()
        desk.page.wait_for_timeout(50)
        assert offered.count() == 0
        while desk.groups():                                  # what stays there would take the next tap
            desk.undo()


def test_the_keyboard_takes_it_too(desk):
    desk.tool('unit')
    put_wrong(desk)
    offered = desk.page.evaluate('missionGenerator.session.offer.get().to')
    desk.page.locator(OFFER).focus()
    desk.page.keyboard.press('Enter')
    [group] = desk.groups()
    assert far(place(group), place(offered)) < 1


def test_a_point_of_a_route_in_a_town_is_offered_on_the_road(editor):
    group = editor.put_tanks(FIELD)
    editor.button('choose.points').click()
    editor.look(TOWN, 13)
    editor.tap(TOWN)
    assert len(editor.group(group)['route']) == 2 and warned(editor)
    editor.tap_mark('offer')
    route = editor.group(group)['route']
    assert len(route) == 2 and off_the_road(editor, place(route[1])) < 2 and {point['formation'] for point in route} == {'On Road'}


def test_a_bridge_a_little_too_far_is_offered(desk):
    bridge = desk.page.evaluate('missionGenerator.terrain.bridges.map(({ x, y }) => ({ x, y }))')
    reach = lambda at: min(far(at, place(item)) for item in bridge)
    at = next((x, y) for x in range(30000, 50000, 100) for y in range(-2000, 15000, 100) if 2550 < reach((x, y)) < 2950)
    desk.tool('target')
    desk.look(at, 13)
    desk.tap(at)
    assert desk.targets() == [] and desk.page.locator('#toast').get_by_role('button', name=TEXTS['offer.take.target']).is_visible()
    desk.tap_mark('offer')
    [target] = desk.targets()
    assert target['kind'] == 'bridge' and abs(far(place(target), at) - reach(at)) < 30
