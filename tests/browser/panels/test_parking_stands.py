"""The parking stands from close: touched with the tool of the flights, and dragged to, by a whole flight or by one aircraft."""
import pytest

from map.editor import Editor

HANDS = {'mouse': (1440, 900, False), 'finger': (820, 1180, True)}
HERZLIYA = 66
SOUTH, NORTH = 8, 22                                  # Marj as Sultan: two airfields that one view holds from close
STANDS = """id => Object.fromEntries(missionGenerator.store.terrain.airfields.find(a => a.id === id).stands
  .map(s => [s.name, [s.x, s.y]]))"""
# the free stands that take the type, whose place is in sight, on the airfields that are close
IN_SIGHT = """([ids, type]) => {
  const bounds = RPMM.map().getBounds(), seen = ({ x, y }) => { const { lat, lon } = RPMM.dcsToLl('Syria', x, y);
    return bounds.contains([lat, lon]); };
  const free = airbaseId => missionGenerator.store.run('list_stands', { airbaseId, type, freeOnly: true }).stands;
  return ids.flatMap(free).filter(seen).length;
}"""


@pytest.fixture(params=HANDS)
def hands(request, online):
    width, height, finger = HANDS[request.param]
    mission = online(width, height, touch=finger).with_terrain()
    mission.start('blank')
    return Editor(mission.page, finger), mission


def between(a, b):
    """A view of two places from close, both above the editing bar."""
    return [(a[0] + b[0]) / 2 - 250, (a[1] + b[1]) / 2], 16


def settle(editor):
    editor.page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')


def flight(editor, field, stands):
    given = {'side': 'blue', 'country': 'CJTF Blue', 'type': 'UH-1H', 'count': len(stands), 'player': True, 'start': 'parkingCold',
             'airbaseId': field, 'stands': stands}
    return editor.ask('add_flight', **given)['groupId']


def parked(editor, group):
    there = editor.group(group)
    return there['route'][0]['airbaseId'], [unit['stand'] for unit in there['units']]


def one_step(editor, gesture):
    """It changes the mission in one step of undo."""
    page = editor.page
    page.evaluate('void (window.before = missionGenerator.store.state)')
    gesture()
    assert page.evaluate('missionGenerator.store.state !== before')
    said = editor.message()
    page.evaluate('void (window.after = missionGenerator.store.state)')
    editor.undo()
    assert page.evaluate('missionGenerator.store.state === before')
    editor.redo()
    assert page.evaluate('missionGenerator.store.state === after')
    return said


def drag_from(editor, ref, view, grip, place):
    """With this in hand and this in sight, takes a mark and puts it on a place."""
    editor.choose(*ref)
    settle(editor)
    editor.look(*view)
    settle(editor)
    editor.drag(grip, place)
    settle(editor)


def rings(editor):
    return editor.page.locator('.mg-free-stand').count()


def test_a_stand_is_touched_and_a_flight_is_dragged_onto_stands(hands):
    editor, mission = hands
    page, at = editor.page, editor.page.evaluate(STANDS, HERZLIYA)
    view = (at['29'], 18)
    editor.tool('flight', flown='UH-1H')
    page.evaluate("missionGenerator.session.tool.set('flight', { count: 4 })")
    editor.look(*view)
    settle(editor)
    # from close, a ring on each free stand in sight that takes the aircraft; none from far, none with another tool
    assert rings(editor) == page.evaluate(IN_SIGHT, [[HERZLIYA], 'UH-1H']) > 5
    editor.look(at['29'], 14)
    settle(editor)
    assert rings(editor) == 0
    editor.look(*view)
    editor.tool('choose')
    settle(editor)
    assert rings(editor) == 0
    editor.tool('flight')
    settle(editor)
    assert rings(editor) > 5
    if not editor.finger:                                           # under the mouse, the flight as it would stand
        page.mouse.move(*editor.spot(at['28']))
        assert page.locator('.mg-next-stand').count() == 4
    said = one_step(editor, lambda: editor.tap(at['28']))
    [group] = editor.groups()
    first = group['id']
    assert parked(editor, first) == (HERZLIYA, ['28', '29', '30', '31'])
    assert said.startswith(mission.text('tool.flight.onStands', stands=page.evaluate(
        "new Intl.ListFormat('fr', { type: 'conjunction' }).format(['28', '29', '30', '31'])")))
    assert page.locator('.mg-next-stand').count() == 0
    # the stand is taken: another flight takes the free ones closest to the finger, and it is said
    page.wait_for_timeout(700)
    editor.tool('flight')
    editor.look(*view)
    settle(editor)
    said = one_step(editor, lambda: editor.tap(at['28']))
    assert len(editor.groups()) == 2 and said.startswith(mission.text('tool.flight.standTaken', stand='28'))
    stands = [unit['stand'] for one in editor.groups() for unit in one['units']]
    assert len(set(stands)) == 8
    editor.undo()
    # the whole flight, dropped on another stand of its airfield
    lead = editor.group(first)['units'][0]['id']
    said = one_step(editor, lambda: drag_from(editor, ('group', first), view, f'unit {lead}', at['29']))
    assert parked(editor, first) == (HERZLIYA, ['29', '30', '31', '32'])
    assert said.startswith(mission.text('stand.flightMoved', name=editor.group(first)['name'], stands=page.evaluate(
        "new Intl.ListFormat('fr', { type: 'conjunction' }).format(['29', '30', '31', '32'])")))
    # and onto a stand of another airfield, where it then comes back too
    south, north = page.evaluate(STANDS, SOUTH), page.evaluate(STANDS, NORTH)
    other = flight(editor, SOUTH, ['09', '08'])
    lead = editor.group(other)['units'][0]['id']
    seen = between(south['09'], north['14'])
    said = one_step(editor, lambda: drag_from(editor, ('group', other), seen, f'unit {lead}', north['14']))
    field, stands = parked(editor, other)
    assert field == NORTH and stands[0] == '14' and len(stands) == 2
    assert editor.group(other)['route'][-1]['airbaseId'] in (None, NORTH) and f'{editor.group(other)["name"]}\u202f: places 14' in said
    assert page.locator('.mg-free-stand').count() == 0


def test_one_aircraft_goes_from_stand_to_stand(hands):
    editor, mission = hands
    page, at = editor.page, editor.page.evaluate(STANDS, SOUTH)
    mine, theirs = flight(editor, SOUTH, ['09', '08']), flight(editor, SOUTH, ['04'])
    first, second = [unit['id'] for unit in editor.group(mine)['units']]
    name, view = editor.group(mine)['name'], (at['08'], 17)
    drag = lambda unit, place, seen=view: drag_from(editor, ('unit', unit), seen, f'unit {unit}', place)
    editor.look(*view)
    editor.choose('unit', second)
    settle(editor)
    assert page.locator('.mg-tool-text').inner_text() == mission.text('choose.unit.parked')
    # while it is dragged, a ring on each free stand that takes it; put back on its own stand, nothing changes
    page.evaluate('void (window.before = missionGenerator.store.state)')
    x, y = editor.hold(f'unit {second}')
    editor.move(*editor.spot(at['06']))
    settle(editor)
    assert rings(editor) > 0
    editor.move(x, y)
    editor.release()
    settle(editor)
    assert page.evaluate('missionGenerator.store.state === before') and parked(editor, mine) == (SOUTH, ['09', '08'])
    # a free stand: it goes alone
    said = one_step(editor, lambda: drag(second, at['06']))
    assert parked(editor, mine) == (SOUTH, ['09', '06']) and said == mission.text('stand.moved', name=name, n=2, stand='06')
    # the stand of the other one of its flight: they trade
    said = one_step(editor, lambda: drag(second, at['09']))
    assert parked(editor, mine) == (SOUTH, ['06', '09']) and said == mission.text('stand.swapped')
    # where it cannot go, nothing moves and the page says why
    page.evaluate('void (window.before = missionGenerator.store.state)')
    drag(second, at['04'])
    assert editor.message() == mission.text('refusal.STAND_TAKEN', stand='04') and parked(editor, theirs) == (SOUTH, ['04'])
    drag(second, [at['09'][0] + 250, at['09'][1] + 250])
    assert editor.message() == mission.text('stand.nowhere')
    north = page.evaluate(STANDS, NORTH)
    drag(first, north['14'], between(at['06'], north['14']))
    assert editor.message() == mission.text('stand.otherField')
    assert page.evaluate('missionGenerator.store.state === before') and page.locator('.mg-free-stand').count() == 0
