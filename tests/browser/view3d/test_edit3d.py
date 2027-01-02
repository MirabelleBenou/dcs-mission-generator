"""What one changes in the view in 3D: the gestures, the refusals and the steps of undo of the map, on the ground that is seen."""
import math

import pytest

from sight import FIELD

SHORE = (40400, 3700)
FURTHER_M = 2300


def far(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def undo_name(view):
    return view.page.evaluate('missionGenerator.store.undoLabel')


def test_a_group_is_dragged_by_one_of_its_units_in_one_step_that_the_window_undoes(page_with):
    view = page_with()
    view.select('group', view.tanks)
    before, name = view.places(view.tanks), undo_name(view)
    view.open().press('north')
    x, y = view.foot()
    view.press_at(x, y)
    view.move(x + 150, y)
    hint = view.view.locator('.mg-hint')
    assert hint.is_visible() and '090°' in hint.inner_text()
    view.release()
    after = view.places(view.tanks)
    by = [(b[0] - a[0], b[1] - a[1]) for a, b in zip(before, after)]
    assert all(far(one, by[0]) < 0.01 for one in by) and by[0][1] > 5 and abs(by[0][0]) < 3, 'all of it, to the east'
    assert far(view.foot(), (x + 150, y)) < 3, 'it stays under the finger'
    view.press('undo')
    assert view.places(view.tanks) == before and undo_name(view) == name
    view.press('redo')
    assert view.places(view.tanks) == after


def test_a_finger_takes_the_unit_that_is_in_hand_alone_and_a_second_finger_gives_up(page_with):
    view = page_with(390, 844, touch=True)
    first, second, third = view.units(view.tanks)
    view.select('unit', second['id'])
    view.open()
    before, (x, y) = view.places(view.tanks), view.foot()
    view.fingers('touchStart', (x, y))
    for step in range(1, 6):
        view.fingers('touchMove', (x - 12 * step, y + 6 * step))
    view.page.wait_for_function("missionGenerator.store.gesturing")
    view.fingers('touchStart', (x - 60, y + 30), (x - 60, y + 130))
    view.fingers('touchEnd')
    assert view.still().places(view.tanks) == before
    x, y = view.foot()
    view.fingers('touchStart', (x, y))
    for step in range(1, 6):
        view.fingers('touchMove', (x - 12 * step, y + 6 * step))
        view.page.wait_for_timeout(30)
    view.fingers('touchEnd')
    after = view.still().places(view.tanks)
    assert after[0] == before[0] and after[2] == before[2] and far(after[1], before[1]) > 3


def test_it_stops_at_the_shore_says_why_and_offers_the_closest_place(page_with):
    view = page_with()
    view.run('move_objects', refs=[{'kind': 'group', 'id': view.truck}], to={'x': SHORE[0], 'y': SHORE[1]})
    view.select('group', view.truck)
    view.open().press('all').press('north')
    x, y = view.foot()
    view.press_at(x, y)
    refused = view.view.locator('.mg-hint.mg-no')
    for step in range(1, 40):
        view.move(x - 12 * step, y, steps=1)
        view.page.wait_for_timeout(40)
        if refused.count() and refused.is_visible() and refused.inner_text() == view.text('map.no.water'):
            break
    assert refused.is_visible(), 'a wood, then the sea'
    view.move(x - 12 * step - 60, y)
    stayed = view.release().places(view.truck)
    assert view.text('map.no.water') in view.message()
    offered = view.view.locator('.mg-3d-offer')
    assert offered.is_visible(), view.message()
    to = view.page.evaluate('missionGenerator.session.offer.get().to')
    offered.click()
    taken = view.still().places(view.truck)
    assert far(taken[0], (to['x'], to['y'])) < 1 and taken != stayed and not offered.is_visible()


@pytest.mark.parametrize('on, start, end', [('forest', (39700, 8100), (39700, 8700)), ('airfield', (41000, 6300), (41000, 5800))])
def test_by_hand_it_follows_onto_a_wood_or_an_airfield_and_stays_there(page_with, on, start, end):
    view = page_with()
    view.run('move_objects', refs=[{'kind': 'group', 'id': view.truck}], to={'x': start[0], 'y': start[1]})
    view.select('group', view.truck)
    view.look(start)
    view.open().press('north')
    x, y = view.foot()
    view.press_at(x, y)
    view.move(x + 100, y)
    view.release()
    per_pixel = (view.places(view.truck)[0][1] - start[1]) / 100
    view.press('undo')
    x, y = view.foot()
    to = x + (end[1] - start[1]) / per_pixel
    view.press_at(x, y)
    for step in range(1, 7):
        view.move(x + (to - x) * step / 6, y, steps=2)
        view.page.wait_for_timeout(100)
        assert far(view.foot(), (x + (to - x) * step / 6, y)) < 3, 'under the hand all along'
    [there] = view.release().places(view.truck)
    ground = view.page.evaluate('([x, y]) => missionGenerator.terrain.ground({ x, y })', list(there))
    assert ground == on and far(there, end) < 60
    warning = view.texts['check.BAD_GROUND.forest'].split('{type}')[1]
    assert (warning in view.message()) is (on == 'forest')


def test_at_the_end_of_the_ground_that_is_shown_it_says_so_and_the_view_follows(page_with):
    view = page_with()
    view.select('group', view.truck)
    view.open().press('all').press('north')
    (before,), (x, y) = view.places(view.truck), view.foot()
    view.press_at(x, y)
    edge = view.view.locator('.mg-hint', has_text=view.text('view3d.edge'))
    for step in range(1, 60):
        view.move(x + 12 * step, y, steps=1)
        view.page.wait_for_timeout(40)
        if edge.count() and edge.is_visible():
            break
    assert edge.is_visible()
    view.move(x + 12 * step + 60, y, steps=1)
    view.release()
    (after,) = view.places(view.truck)
    assert 1200 < after[1] - before[1] < 1700, 'as far as the ground goes, whatever the hand did beyond'
    assert not edge.is_visible()
    # it is now in the middle of the ground, where it was when it was taken
    view.still().press('all').press('north')
    assert far(view.still().foot(), (x, y)) < 60


def test_the_handle_turns_it_and_so_do_the_arrows_on_the_handle(page_with):
    view = page_with()
    view.select('group', view.truck)
    view.open().press('north')
    (x, y), handle = view.foot(), view.handle()
    away = y - handle[1]
    view.press_at(*handle)
    view.move(x + away, y)
    view.release()
    assert view.units(view.truck)[0]['headingDeg'] == 90 and view.places(view.truck) == [(FIELD[0], FIELD[1] + 300)]
    view.view.locator('.mg-3d-turn').focus()
    view.page.keyboard.press('ArrowRight')
    assert view.still().units(view.truck)[0]['headingDeg'] == 95
    view.press('undo')
    assert view.units(view.truck)[0]['headingDeg'] == 90


def test_escape_gives_up_and_what_is_locked_stays(page_with):
    view = page_with()
    view.select('group', view.tanks)
    view.open()
    before, (x, y) = view.places(view.tanks), view.foot()
    view.press_at(x, y)
    view.move(x + 90, y + 40)
    view.page.keyboard.press('Escape')
    view.move(x + 120, y + 40)
    assert view.release().places(view.tanks) == before and view.chosen()['id'] == view.tanks
    view.run('lock_groups', groupIds=[view.tanks], locked=True)
    assert not view.still().view.locator('.mg-3d-turn').is_visible()
    view.press_at(x, y)
    view.move(x + 90, y + 40)
    assert view.view.locator('.mg-hint').inner_text() == view.text('choose.locked')
    assert view.release().places(view.tanks) == before


def test_a_mission_that_is_only_read_turns_under_the_hand(page_with):
    view = page_with()
    view.select('group', view.tanks)
    view.open()
    before, (x, y) = view.places(view.tanks), view.foot()
    view.press('edit')
    assert view.page.evaluate('tapMode') == 'read' and not view.page.locator('.mg-tools').is_visible()
    needle = view.view.locator('[name="view3d.north"] svg').get_attribute('style')
    view.press_at(x, y)
    view.move(x + 90, y + 40)
    assert view.release().places(view.tanks) == before
    assert view.view.locator('[name="view3d.north"] svg').get_attribute('style') != needle
    view.press('edit')
    assert view.page.locator('.mg-tools').is_visible()


@pytest.mark.parametrize('width, height, touch', [(1280, 800, False), (390, 844, True)])
def test_a_tool_puts_a_group_where_the_ground_is_touched_and_it_is_taken_away(page_with, width, height, touch):
    view = page_with(width, height, touch=touch)
    view.open()
    tools = view.page.locator('.mg-tool-row [role=radio]')
    assert [text.strip() for text in tools.all_inner_texts()] == [view.text(f'tool.{name}')
                                                                  for name in ('choose', 'unit', 'template', 'building')]
    there = {group['id'] for group in view.groups()}
    tools.nth(1).click()
    box = view.view.bounding_box()
    spot = (box['x'] + box['width'] * 0.36, box['y'] + box['height'] * (0.4 if touch else 0.55))
    view.page.touchscreen.tap(*spot) if touch else view.page.mouse.click(*spot)
    [new] = [group for group in view.still().groups() if group['id'] not in there]
    assert view.chosen()['id'] == new['id'] and view.text('tool.placed') in view.message()
    assert far(view.foot(), spot) < 6 or not touch, 'it stands where the finger was'
    assert view.page.locator('.mg-mark[data-grip="group %d"]' % new['id']).count() == 1, 'the map has it too'
    view.page.locator('.mg-tools [name="choose-delete"]').click()
    assert {group['id'] for group in view.still().groups()} == there
    view.select('group', view.truck)
    view.still().view.locator('canvas').focus()
    view.page.keyboard.press('Delete')
    assert view.truck not in {group['id'] for group in view.still().groups()}
    view.press('undo')
    assert view.truck in {group['id'] for group in view.groups()}


def test_the_ground_goes_on_beyond_the_first_table_and_nothing_jumps(page_with):
    view = page_with()
    view.run('add_group', side='blue', country='USA', name='Further', pos={'x': FIELD[0], 'y': FIELD[1] + FURTHER_M},
             units=[{'type': 'M-1 Abrams'}])
    view.select('group', view.truck)
    view.open().press('north')
    for _ in range(12):
        view.page.keyboard.press('-')
    view.still()
    names, (x, y) = view.view.locator('.mg-3d-label'), view.foot()
    assert names.filter(has_text='Further').count() == 0
    view.press_at(x, y, 'right')
    view.move(x - 150, y)
    assert far(view.still().foot(), (x - 150, y)) < 2, 'the ground goes with the hand, over the change of table as well'
    view.release('right')
    further = names.filter(has_text='Further')
    view.press('all')
    for _ in range(40):
        view.page.keyboard.press('ArrowRight')
        view.still()
        if further.count() and further.is_visible():
            break
    assert further.is_visible() and view.view.locator('.mg-3d-notes').inner_text() == ''


def test_two_fingers_slide_the_ground_and_move_nothing_of_the_mission(page_with):
    view = page_with(390, 844, touch=True)
    view.select('group', view.truck)
    view.open()
    before, (x, y) = view.places(view.truck), view.foot()
    view.fingers('touchStart', (x, y))                            # the first one comes down on the truck
    view.fingers('touchStart', (x, y), (x, y + 120))
    for step in range(1, 7):
        view.fingers('touchMove', (x - 10 * step, y + 10 * step), (x - 10 * step, y + 120 + 10 * step))
    view.fingers('touchEnd')
    assert view.still().places(view.truck) == before
    assert far(view.foot(), (x - 60, y + 60)) < 12


def test_the_arrows_on_the_screen_slide_the_ground_as_long_as_they_are_held(page_with):
    view = page_with()
    view.select('group', view.truck)
    view.open()
    x, y = view.foot()
    view.press('left')
    step = view.foot()[0] - x
    assert 80 < step < 140 and abs(view.foot()[1] - y) < 6
    arrow = view.view.locator('[name="view3d.right"]').bounding_box()
    view.press_at(arrow['x'] + 20, arrow['y'] + 20)
    for _ in range(100):                                          # a busy machine draws few pictures: held long enough, it goes on
        view.page.wait_for_timeout(100)
        if view.foot()[0] < x - 1.5 * step:
            break
    view.release()
    assert view.foot()[0] < x - 1.5 * step, 'one step only'
    stopped = view.foot()
    view.page.wait_for_timeout(300)
    assert view.foot() == stopped
    view.view.locator('[name="view3d.up"]').focus()
    view.page.keyboard.press('Enter')
    assert view.still().foot()[1] > stopped[1] + 50


def test_an_ensemble_stands_there_before_it_is_put(page_with):
    view = page_with()
    view.open()
    view.page.evaluate("missionGenerator.session.tool.set('template', { template: 'east-base-camp', side: 'red', level: 'normal' })")
    box, before = view.view.bounding_box(), len(view.groups())
    middle = (box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    bar = view.page.locator('.mg-tools')

    def picture():
        """Under the middle of the table, where nothing stands: no bar, no command and no name."""
        view.page.mouse.move(box['x'] + 5, box['y'] + 5)
        return view.still().page.screenshot(clip={'x': middle[0] - 100, 'y': middle[1] - 20, 'width': 200, 'height': 80})
    empty = picture()
    view.page.mouse.click(*middle)
    assert picture() != empty and len(view.groups()) == before, 'it is seen, and nothing is put'
    assert bar.locator('.mg-ensemble-said').is_visible()
    bar.locator('[name="ensemble.cancel"]').click()
    assert picture() == empty, 'it goes away'
    view.page.mouse.click(*middle)
    bar.locator('[name="ensemble.place"]').click()
    assert len(view.groups()) > before + 10


@pytest.mark.parametrize('finger', [False, True], ids=['mouse', 'finger'])
def test_in_3d_too_the_handle_of_ships_turns_them_with_their_route(page_with, finger):
    view = page_with(*(1024, 768) if finger else (), touch=finger)
    x, y = 40400, -1500
    ships = view.run('add_ships', side='blue', country='USA', pos={'x': x, 'y': y}, route=[{'pos': {'x': x + 2500, 'y': y}}],
                     units=[{'type': 'PERRY', 'pos': {'x': x, 'y': y}}, {'type': 'PERRY', 'pos': {'x': x - 600, 'y': y}}])['groupId']
    view.select('group', ships)
    view.look((x, y))
    view.open().press('north')
    (foot_x, foot_y), handle = view.foot(), view.handle()
    to = (foot_x + math.dist((foot_x, foot_y), handle), foot_y)
    if finger:
        view.fingers('touchStart', handle)
        for step in range(1, 5):
            view.fingers('touchMove', (handle[0] + (to[0] - handle[0]) * step / 4, handle[1] + (to[1] - handle[1]) * step / 4))
        view.fingers('touchEnd')
    else:
        view.press_at(*handle)
        view.move(*to)
        view.release()
    (lead, escort), route = view.still().places(ships), view.run(
        'get_object', ref={'kind': 'group', 'id': ships}, parts=['route'])['object']['route']
    assert lead == (x, y) and math.dist(escort, (x, y - 600)) < 1 and math.dist((route[1]['x'], route[1]['y']), (x, y + 2500)) < 1
    view.press('undo')
    assert view.places(ships) == [(x, y), (x - 600, y)]
