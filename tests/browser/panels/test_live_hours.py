"""The hours follow the hand: a point that is dragged on the map moves the departure of its flight, and a late one is said."""
import math
import re

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from map.editor import SPOT, Editor
from user import draw_together
from test_together import FOLDED

TEAM = """() => Object.fromEntries([...document.querySelectorAll('.mg-time-line')].map(line =>
  [line.querySelector('b').textContent, line.title]))"""
SHIFTED = """([id, index, north, east]) => {
  const { x, y } = missionGenerator.store.run('get_object', { ref: { kind: 'group', id }, parts: ['route'] }).object.route[index];
  return [x + north, y + east];
}"""


def hours_of(mission, name):
    return mission.page.evaluate(TEAM)[name]


def main_flight(mission):
    team = mission.page.evaluate('missionGenerator.store.state.meta.generator.summary.package')
    name = next(flight['name'] for flight in team['flights'] if flight['slot'] == 'flight1')
    ids = mission.page.evaluate('missionGenerator.store.state.meta.generator.slots.flight1')
    return name, ids[0] if isinstance(ids, list) else ids


def hours_of_route(page, id):
    return page.evaluate("""id => missionGenerator.store.run('get_object', { ref: { kind: 'group', id }, parts: ['route'] })
      .object.route.map(({ etaS }) => etaS)""", id)


def spot_of(mission, id, index, north=0, east=0):
    return mission.page.evaluate(SPOT, mission.page.evaluate(SHIFTED, [id, index, north, east]))


def aside(page, id, index, metres):
    """How far to the north and to the east a point goes so many metres aside, on the side where that makes the way the longest."""
    before, at, after = page.evaluate("""([id, index]) => missionGenerator.store.run('get_object', { ref: { kind: 'group', id },
      parts: ['route'] }).object.route.slice(index - 1, index + 2).map(({ x, y }) => [x, y])""", [id, index])
    shifts = [(metres * math.cos(i * math.pi / 4), metres * math.sin(i * math.pi / 4)) for i in range(8)]
    way = lambda shift: sum(math.dist((at[0] + shift[0], at[1] + shift[1]), end) for end in (before, after))
    return max(shifts, key=way)


def test_the_bars_follow_a_point_that_the_mouse_drags(online):
    mission = online(1440, 900).with_terrain()
    page = mission.page
    draw_together(mission)
    name, id = main_flight(mission)
    mission.edit()
    # the first away leaves as the mission opens: five minutes later, it has the room to leave earlier
    mission.run('set_waypoint', {'groupId': id, 'index': 1, 'etaS': hours_of_route(page, id)[1] + 300})
    mission.select('group', id)
    before = hours_of(mission, name)
    page.evaluate("ref => missionGenerator.session.show({ kind: 'group', id: ref, way: true })", id)
    mission.select('group', id)
    page.locator('.mg-mark[data-grip="point 1"]').wait_for()
    (x, y), (to_x, to_y) = spot_of(mission, id, 1), spot_of(mission, id, 1, *aside(page, id, 1, 8000))
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move((x + to_x) / 2, (y + to_y) / 2)
    page.mouse.move(to_x, to_y)
    page.wait_for_function('([name, before]) => [...document.querySelectorAll(".mg-time-line")].some(line => '
                           'line.querySelector("b").textContent === name && line.title !== before)', arg=[name, before])
    page.wait_for_timeout(500)                                        # it had changed half way there already
    during = hours_of(mission, name)
    page.mouse.up()
    after = hours_of(mission, name)
    assert during == after != before
    over = lambda text: re.search(r'objectif à ([\d:hH\s]+\d)', text).group(1)
    assert over(after) == over(before)                                # its hour over the objective holds, its departure moves
    page.keyboard.press('Control+z')
    assert hours_of(mission, name) == before


@pytest.mark.parametrize('width, touch', [(1440, False), (390, True)])
def test_a_late_flight_is_in_amber_and_the_others_are_set_by_it(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    page = mission.page
    draw_together(mission)
    name, id = main_flight(mission)
    if width >= 1024:
        assert page.locator(FOLDED).count() == 1
    x, y = page.evaluate(SHIFTED, [id, 1, 30000, 30000])
    mission.run('move_waypoint', {'groupId': id, 'index': 1, 'to': {'x': x, 'y': y}})
    if width < 1024:
        mission.tab('mission')
    # four flights: folded the first time, but for one that is late
    assert page.locator('[data-fold="mission.timeline"] .mg-section-body').is_visible()
    line = page.locator('.mg-time-line.mg-apart')
    assert line.locator('b').inner_text() == name
    assert re.fullmatch(r'\+\d+\smin', line.locator('strong').inner_text())
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    for theme in THEMES:
        set_theme(page, theme)
        assert page.evaluate(CONTRAST) == [], theme
    others = {other: hours for other, hours in page.evaluate(TEAM).items() if other != name}
    late = hours_of(mission, name)
    follow = mission.field(f'timeline.follow.{id}')
    assert follow.inner_text() == mission.text('timeline.follow', name=name)
    follow.scroll_into_view_if_needed()
    mission.step_in('mission', lambda: follow.tap() if touch else follow.click(), 'op.teamHour')
    assert page.locator('.mg-apart').count() == 0 and page.locator('.mg-time-apart').count() == 0
    now = page.evaluate(TEAM)
    assert all(now[other] != hours for other, hours in others.items())
    assert now[name] == late                                           # the one that the others are set by stays where it is


def test_on_a_phone_a_point_that_makes_its_flight_late_says_so_under_the_finger(online):
    mission = online(390, 844, touch=True).with_terrain()
    page, editor = mission.page, Editor(mission.page, finger=True)
    draw_together(mission)
    name, id = main_flight(mission)
    mission.edit()
    mission.select('group', id)
    page.evaluate("ref => missionGenerator.session.show({ kind: 'group', id: ref, way: true })", id)
    editor.mark('point 1').wait_for()
    before = hours_of_route(page, id)
    x, y = editor.hold('point 1')
    ends = [spot_of(mission, id, index) for index in (0, 2)]
    corners = [(40, 250), (350, 250), (40, 560), (350, 560)]         # what the bars leave of the map
    to_x, to_y = max(corners, key=lambda corner: sum(math.dist(corner, end) for end in ends))
    editor.move((x + to_x) / 2, (y + to_y) / 2)
    editor.move(to_x, to_y)
    editor.release()
    assert hours_of_route(page, id) != before
    toast = page.locator('#toast')
    said = mission.text('timeline.late', name=name, minutes='#').split('#')
    assert all(part in toast.text_content() for part in said), toast.text_content()
    toast.get_by_role('button', name=mission.text('timeline.follow', name=name)).tap()
    mission.tab('mission')
    assert page.locator('.mg-time-line').count() == 4 and page.locator('.mg-apart').count() == 0
