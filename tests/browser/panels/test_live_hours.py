"""The hours follow the hand: a point that is dragged on the map moves the departure of its flight, and a late one is said."""
import re

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS
from map.editor import SPOT
from user import draw_together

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


def spot_of(mission, id, index, north=0, east=0):
    return mission.page.evaluate(SPOT, mission.page.evaluate(SHIFTED, [id, index, north, east]))


def test_the_bars_follow_a_point_that_the_mouse_drags(online):
    mission = online(1440, 900).with_terrain()
    page = mission.page
    draw_together(mission)
    name, id = main_flight(mission)
    mission.edit()
    mission.select('group', id)
    before = hours_of(mission, name)
    page.evaluate("ref => missionGenerator.session.show({ kind: 'group', id: ref, way: true })", id)
    mission.select('group', id)
    page.locator('.mg-mark[data-grip="point 1"]').wait_for()
    (x, y), (to_x, to_y) = spot_of(mission, id, 1), spot_of(mission, id, 1, 3000, 4000)
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move((x + to_x) / 2, (y + to_y) / 2)
    page.mouse.move(to_x, to_y)
    page.wait_for_function('([name, before]) => [...document.querySelectorAll(".mg-time-line")].some(line => '
                           'line.querySelector("b").textContent === name && line.title !== before)', arg=[name, before])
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
    x, y = page.evaluate(SHIFTED, [id, 1, 30000, 30000])
    mission.run('move_waypoint', {'groupId': id, 'index': 1, 'to': {'x': x, 'y': y}})
    if width < 1024:
        mission.tab('mission')
    line = page.locator('.mg-time-line.mg-apart')
    assert line.locator('b').inner_text() == name
    assert re.fullmatch(r'\+\d+\smin', line.locator('strong').inner_text())
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == [] and page.evaluate(CONTRAST) == []
    others = {other: hours for other, hours in page.evaluate(TEAM).items() if other != name}
    late = hours_of(mission, name)
    follow = mission.field(f'timeline.follow.{id}')
    assert follow.inner_text() == mission.text('timeline.follow', name=name)
    follow.scroll_into_view_if_needed()
    mission.step_in('mission', lambda: follow.tap() if touch else follow.click(), 'op.teamHour')
    assert page.locator('.mg-apart').count() == 0 and page.locator('.mg-time-apart').count() == 0
    now = page.evaluate(TEAM)
    assert all(now[other] != hours for other, hours in others.items()) and now[name] != late
