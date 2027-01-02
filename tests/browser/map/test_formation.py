"""The handle of a group of ships, with a mouse and with a finger: the group and its route turn together."""
import math

from editor import FIELD, TEXTS

SEA = (40400, -1500)
SHIPS = [(0, 0), (-600, 300), (-200, -900)]          # from the first ship: north, east
NORTH, EAST = (SEA[0] + 2500, SEA[1]), (SEA[0], SEA[1] + 2500)


def turned(place, deg):
    """A place of the group seen from its first ship, turned to the right."""
    north, east = place[0] - SEA[0], place[1] - SEA[1]
    sin, cos = math.sin(math.radians(deg)), math.cos(math.radians(deg))
    return SEA[0] + north * cos - east * sin, SEA[1] + north * sin + east * cos


def as_placed(editor, group, deg):
    ships = editor.group(group)
    starts = [(SEA[0] + north, SEA[1] + east) for north, east in SHIPS]
    for unit, start in zip(ships['units'], starts):
        assert math.dist((unit['x'], unit['y']), turned(start, deg)) < 1 and unit['headingDeg'] == deg, (unit, deg)
    assert math.dist((ships['route'][1]['x'], ships['route'][1]['y']), turned(NORTH, deg)) < 1


def test_the_handle_of_a_group_of_ships_turns_it_with_its_route_and_a_column_on_a_route_has_none(editor):
    made = editor.ask('add_ships', side='blue', country='USA', pos={'x': SEA[0], 'y': SEA[1]}, route=[{'pos': {'x': NORTH[0],
                      'y': NORTH[1]}}], units=[{'type': 'PERRY', 'pos': {'x': SEA[0] + n, 'y': SEA[1] + e}} for n, e in SHIPS])
    group, words = made['groupId'], editor.page.locator('.mg-tool-text')
    editor.choose('group', group)
    editor.look(SEA, 13)
    assert TEXTS['choose.onRoute.ship'] in words.inner_text() and editor.mark('heading').count() == 1
    as_placed(editor, group, 0)
    for other in ('insert 0', 'point 1'):                  # the handle looks along the first leg, and hides nothing of it
        for zoom in (12, 13):
            editor.look(SEA, zoom)
            marks = [editor.mark(grip).bounding_box() for grip in ('heading', other) if editor.mark(grip).count()]
            centres = [(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2) for box in marks]
            assert len(centres) < 2 or math.dist(*centres) >= 43, (zoom, other, centres)
    editor.drag('heading', EAST)
    as_placed(editor, group, 90)
    editor.undo()                                                                  # one step for the whole gesture
    as_placed(editor, group, 0)
    editor.choose('unit', made['unitIds'][1])
    assert words.inner_text() == TEXTS['choose.unit.onRoute'] and editor.mark('heading').count() == 0
    tanks = editor.put_tanks()
    editor.ask('add_waypoint', groupId=tanks, point={'pos': {'x': FIELD[0] + 1500, 'y': FIELD[1]}})
    editor.look(FIELD, 13)
    assert TEXTS['choose.onRoute'] in words.inner_text() and editor.mark('heading').count() == 0
    alone = editor.ask('add_ships', side='blue', country='USA', pos={'x': SEA[0] - 1500, 'y': SEA[1]}, units=[{'type': 'PERRY'}])
    editor.choose('unit', alone['unitIds'][0])                                     # a ship in hand with no route: as a vehicle
    editor.look((SEA[0] - 1500, SEA[1]), 13)
    assert editor.mark('heading').count() == 1
    editor.choose('group', group)
    head = editor.page.locator('[data-fold="group.formation"] .ui-fold-head').first
    if editor.finger and not head.is_visible():                                    # on a small screen, the card is to be opened
        editor.page.locator('[name="choose-details"]').click()
    head.click()                                                                   # the section is folded
    field = editor.page.locator('[name="group.heading"]')
    assert editor.page.get_by_text(TEXTS['formation.onRoute.ship']).count() == 1
    field.fill('90')                                                               # the field turns the route as the handle does
    field.press('Enter')
    as_placed(editor, group, 90)
