"""What stands in the way of what is in hand, and gives it up: a point of its route, the editing bar, its name, the credits."""
import time

import pytest

from editor import FIELD, TEXTS, Editor

BASE = 21                        # of the small terrain
FAR_OFF = (FIELD[0] - 500, FIELD[1] + 700)
BOXES = """grips => {
  const all = [...document.querySelectorAll('#map .mg-mark[data-grip], #map .mg-tag[data-grip]')];
  return all.filter(({ dataset }) => grips.includes(dataset.grip)).map(mark => (mark.matches('.mg-tag') ? mark.firstElementChild : mark))
    .map(mark => mark.getBoundingClientRect()).map(({ top, bottom }) => [top, bottom]);
}"""


def place(thing):
    return (thing['x'], thing['y'])


def patrol(editor, legs=((900, 0), (900, 900), (0, 0))):
    """A column of tanks whose last point is where it starts, chosen by a tap; gives it."""
    group = editor.put_tanks()
    x, y = place(editor.group(group))
    editor.ask('set_route', groupId=group, points=[{'pos': {'x': x + dx, 'y': y + dy}} for dx, dy in legs])
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    return editor.group(group)


def bar_top(editor):
    return editor.page.locator('.mg-tools').bounding_box()['y']


def boxes(editor, *grips):
    return editor.page.evaluate(BOXES, list(grips))


def centre(editor):
    return editor.page.evaluate('() => { const { lat, lng } = RPMM.map().getCenter(); return [lat, lng]; }')


@pytest.mark.parametrize('zoom, east', [(13, 1200), (16, 60)])
def test_a_patrol_goes_before_the_point_that_comes_back_on_it_and_takes_its_round_along(editor, zoom, east):
    before, to = patrol(editor), (FIELD[0], FIELD[1] + east)
    group = before['id']
    editor.look(FIELD, zoom)
    editor.tap(FIELD)
    assert editor.chosen()[:2] == ('group', group)
    start, end = editor.spot(FIELD), editor.spot(to)
    editor.press(*start)
    for i in range(1, 5):
        editor.move(start[0] + (end[0] - start[0]) * i / 4, start[1] + (end[1] - start[1]) * i / 4)
    editor.release()
    after = editor.group(group)
    assert abs(after['x'] - to[0]) < 40 and abs(after['y'] - to[1]) < 40
    by = {(round(new['x'] - old['x'], 3), round(new['y'] - old['y'], 3)) for old, new in zip(before['route'], after['route'])}
    assert len(by) == 1 and (0, 0) not in by
    assert editor.page.locator('.mg-aside').inner_text() == '3'                    # the round still closes on the group
    editor.undo()
    assert editor.group(group) == before


def test_from_close_the_second_touch_takes_the_unit_in_front_not_the_point_on_it(editor):
    group = patrol(editor)
    editor.look(FIELD, 16)
    for wanted in (('group', group['id']), ('unit', group['units'][0]['id'])):
        editor.tap(FIELD)
        assert editor.chosen()[:2] == wanted


@pytest.mark.parametrize('zoom', [13, 16])
def test_the_points_that_come_back_on_the_group_have_one_mark(editor, zoom):
    group = patrol(editor, [(900, 0), (0, 0), (900, 0), (0, 0)])
    editor.look(FIELD, zoom)
    editor.choose('group', group['id'])
    mark = editor.page.locator('.mg-aside .mg-knob')
    assert mark.count() == 1 and mark.inner_text() == '2, 4'
    box, symbol = mark.bounding_box(), editor.mark(f'group {group["id"]}').bounding_box()
    centre_x, centre_y = symbol['x'] + symbol['width'] / 2, symbol['y'] + symbol['height'] / 2
    assert box['height'] < box['width'] < 60
    assert not (box['x'] < centre_x < box['x'] + box['width'] and box['y'] < centre_y < box['y'] + box['height'])


@pytest.mark.parametrize('door', ['waypoints', 'list'])
def test_the_point_that_is_on_its_group_is_taken_by_its_two_doors(editor, door):
    before = patrol(editor)
    group = before['id']
    editor.look(FIELD, 13)
    editor.choose('group', group)
    assert editor.mark('point 1').count() == 1 and editor.mark('point 3').count() == 0
    if door == 'waypoints':
        editor.button('choose.points').click()
    else:
        narrow = editor.page.locator('.mg-bottom').is_visible()
        if narrow:
            editor.button('choose.details').click()
        editor.page.locator('.mg-panel [name="point.3"]').click()
    editor.look(FIELD, 13)
    editor.drag('point 3', FAR_OFF)
    after = editor.group(group)
    assert place(after) == place(before) and place(after['route'][3]) != place(before['route'][3])
    assert after['route'][:3] == before['route'][:3]


# in the bar of a chosen group: a text, and the tool that puts buildings
TEXT, BUILDING = '.mg-tool-name', '.mg-tool-row button:nth-child(4)'


def low(editor, group, target):
    """Brings a group where this part of the bar will come once it is chosen, or just above the bar if it does not grow so far. Nothing is
    in hand. Gives where its first unit is on the screen."""
    editor.look(FIELD, 16)
    editor.choose('group', group['id'])
    box = editor.page.locator(target).bounding_box()
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    to_x, to_y = box['x'] + box['width'] / 2, min(box['y'] + box['height'] / 2, bar_top(editor) - 20)
    x, y = editor.spot(place(group))
    editor.page.evaluate('by => RPMM.map().panBy(by, { animate: false })', [x - to_x, y - to_y])
    editor.page.evaluate('new Promise(done => requestAnimationFrame(done))')
    return editor.spot(place(group))


def taps(editor, spot, *waits_ms):
    """Taps in the same place of the screen, so many milliseconds apart."""
    editor.tap_at(*spot)
    for wait_ms in waits_ms:
        editor.page.wait_for_timeout(wait_ms)
        editor.tap_at(*spot)


@pytest.fixture(params=[(1440, 900, False), (820, 1180, True), (390, 844, True)], ids=['mouse', 'tablet', 'phone'])
def grown(open_page, request):
    """Where the bar grows under a finger: a phone, and a tablet held upright."""
    width, height, touch = request.param
    return Editor(open_page(width, height, touch=touch), touch).start()


@pytest.mark.parametrize('target', [TEXT, BUILDING], ids=['text', 'tool'])
@pytest.mark.parametrize('wait_ms', [120, 350])
def test_a_second_tap_in_the_same_place_takes_the_unit_not_what_came_under_the_finger(grown, wait_ms, target):
    editor = grown
    group = editor.group(editor.put_tanks())
    spot = low(editor, group, target)
    taps(editor, spot, wait_ms)
    assert editor.chosen()[:2] == ('unit', group['units'][0]['id'])
    assert bar_top(editor) < spot[1] or not editor.finger
    taps(editor, spot, wait_ms)
    assert editor.tool_in_hand() == 'choose' and len(editor.groups()) == 1


@pytest.fixture(params=[(820, 1180), (390, 844)], ids=['tablet', 'phone'])
def hand(open_page, request):
    """A tablet is held upright here: from 1024 px on the bar is one line, and does not grow under the finger."""
    return Editor(open_page(*request.param, touch=True), True).start()


def test_a_tap_that_comes_later_is_for_the_bar_and_the_next_one_puts_nothing(hand):
    group = hand.group(hand.put_tanks())
    spot = low(hand, group, BUILDING)
    taps(hand, spot, 900)
    assert hand.tool_in_hand() == 'building' and hand.page.locator('.mg-tools').bounding_box()['y'] > spot[1], 'the bar is smaller now'
    taps(hand, spot, 120)
    assert len(hand.groups()) == 1


def test_a_finger_that_came_down_before_the_bar_takes_no_tool(hand):
    group = hand.group(hand.put_tanks())
    spot = low(hand, group, BUILDING)
    hand.press(*spot)
    hand.choose('group', group['id'])
    hand.page.wait_for_function('y => document.querySelector(".mg-tools").getBoundingClientRect().top < y', arg=spot[1])
    hand.release()
    assert hand.tool_in_hand() == 'choose' and hand.groups() == [group]


def test_in_read_mode_the_card_that_opens_under_the_finger_takes_nothing_away(hand):
    group = hand.group(hand.put_tanks())
    hand.page.locator('#tapmode [data-tap=read]').click()
    hand.look(FIELD, 13)
    box = hand.page.locator('.mg-card-map').get_by_role('button', name=TEXTS['choose.delete']).bounding_box()
    hand.page.evaluate('missionGenerator.session.selection.set(null)')
    (x, y), to_x, to_y = hand.spot(FIELD), box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    hand.page.evaluate('by => RPMM.map().panBy(by, { animate: false })', [x - to_x, y - to_y])
    hand.page.evaluate('new Promise(done => requestAnimationFrame(done))')
    taps(hand, (to_x, to_y), 120, 120)
    assert hand.groups() == [group] and hand.chosen()[:2] == ('group', group['id'])


def test_a_flight_on_its_base_goes_before_the_point_where_it_lands(editor):
    route = [{'pos': {'x': FIELD[0], 'y': FIELD[1]}}, {'pos': {'x': 0, 'y': 0}, 'type': 'land', 'airbaseId': BASE}]
    flight = editor.ask('add_flight', side='blue', country='USA', type='UH-1H', count=1, player=True, start='parkingCold', airbaseId=BASE,
                        route=route)['groupId']
    before = editor.group(flight)
    editor.look(place(before), 11)
    editor.tap(place(before))
    assert editor.chosen()[:2] == ('group', flight) and editor.mark('point 2').count() == 0
    beside = (place(before)[0] + 5000, place(before)[1])
    editor.drag(f'group {flight}', beside)                             # from base to base alone: there is none here
    nowhere = TEXTS['base.nowhere'].replace('{name}', before['name'])
    assert editor.group(flight) == before and editor.message() == nowhere
    # its point says that it is on a base, and what can be done
    editor.page.evaluate('id => missionGenerator.session.selection.set({ kind: "group", id, point: 2 })', flight)
    assert editor.page.locator('.mg-tool-text').inner_text() == TEXTS['choose.point.home'].replace('{n}', '2')
    editor.drag('point 2', beside)
    assert editor.group(flight) == before and editor.message() == nowhere
    editor.button('choose.removePoint').click()
    assert len(editor.group(flight)['route']) == 2


def test_the_bar_that_grows_does_not_cover_what_was_just_chosen(editor):
    group = editor.put_tanks()
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    editor.look(FIELD, 13)
    x, y = editor.spot(FIELD)
    editor.page.evaluate('by => RPMM.map().panBy([0, -by], { animate: false })', bar_top(editor) - 30 - y)      # just above the bar
    low = editor.spot(FIELD)
    editor.tap(FIELD)
    assert editor.chosen()[:2] == ('group', group)
    parts = boxes(editor, f'group {group}', f'whole {group}', 'heading')
    assert len(parts) == 3 and all(bottom <= bar_top(editor) for _, bottom in parts)
    assert bar_top(editor) - max(bottom for _, bottom in parts) < 20 and low[1] - editor.spot(FIELD)[1] > 0        # and no more than that
    # what stands high enough leaves the map where it is
    editor.look(FIELD, 13)
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    seen = centre(editor)
    editor.tap(FIELD)
    assert editor.chosen()[:2] == ('group', group) and centre(editor) == seen


def test_the_map_waits_for_the_hand_that_moves_a_group_under_the_bar(editor):
    group = editor.put_tanks()
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    editor.look(FIELD, 13)
    seen, spot, top = centre(editor), editor.spot(FIELD), bar_top(editor)
    editor.press(*spot)
    for y in (spot[1] + 20, (spot[1] + top) / 2, top - 20):
        editor.move(spot[0], y)
        assert centre(editor) == seen
    editor.release()
    assert editor.chosen()[:2] == ('group', group) and centre(editor) != seen
    assert all(bottom <= bar_top(editor) for _, bottom in boxes(editor, f'group {group}', 'heading'))


def test_the_whole_mission_is_shown_above_the_bar(editor):
    for north in (-9000, 9000):
        editor.ask('add_target', kind='free', pos={'x': FIELD[0] + north, 'y': FIELD[1]})
    editor.put_tanks()
    editor.look(FIELD, 9)
    editor.page.get_by_role('button', name=TEXTS['map.overview.mission'], exact=True).click()
    parts = boxes(editor, 'target 1', 'target 2')
    assert len(parts) == 2 and all(bottom <= bar_top(editor) for _, bottom in parts)


@pytest.mark.parametrize('tool', ['building', 'unit'])
def test_in_a_row_a_tap_on_the_name_of_what_was_just_put_puts_one_more(editor, tool):
    editor.look(FIELD, 14)
    editor.tool(tool)
    editor.button('tool.inARow').click()
    editor.tap(FIELD)
    [group] = editor.groups()
    editor.page.wait_for_function("!document.querySelector('#toast.show')")                # the message of what was put is in front
    box = editor.page.locator(f'.mg-tag[data-grip="whole {group["id"]}"] span').bounding_box()
    editor.tap_at(box['x'] + box['width'] * .7, box['y'] + box['height'] / 2)
    assert len(editor.groups()) == 2 and editor.tool_in_hand() == tool


@pytest.mark.parametrize('stands', ['card', 'pencil'])
def test_the_credits_stay_free_of_what_stands_at_the_bottom_of_the_map(editor, stands):
    editor.put_tanks()
    editor.page.locator(f'#tapmode [data-tap={"read" if stands == "card" else "draw"}]').click()
    other = editor.page.locator('.mg-card-map' if stands == 'card' else '#dr-bar').bounding_box()
    credits = editor.page.locator('#map .rp-info')
    editor.page.wait_for_function("""() => {
      const { left, right, top, bottom } = document.querySelector('#map .rp-info').getBoundingClientRect();
      return [[left, top], [right, bottom], [(left + right) / 2, (top + bottom) / 2]]
        .every(([x, y]) => [...document.querySelectorAll('.mg-card-map, #dr-bar')].every(bar => {
          const box = bar.getBoundingClientRect();
          return x < box.left || x > box.right || y < box.top || y > box.bottom;
        }));
    }""")
    assert other and credits.is_visible()
