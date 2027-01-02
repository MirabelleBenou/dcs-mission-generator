"""The parking stands from close: touched with the tool of the flights, and dragged to, by a whole flight or by one aircraft."""
import pytest

from map.editor import Editor

HANDS = {'mouse': (1440, 900, False), 'finger': (820, 1180, True)}
HERZLIYA = 66
SOUTH, NORTH = 8, 22                                  # Marj as Sultan: two airfields that one view holds from close
HC01 = 69                                             # a heliport of three stands, the middle one under its symbol
DAMASCUS, HS20 = 7, 111                               # the stand 020 of the first is closer to the second than to its own middle
READY_3D = "document.querySelector('.mg-3d-commands [name=\"view3d.all\"]:enabled') !== null"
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
    mission = online(width, height, touch=finger, allow='GL Driver Message').with_terrain()     # what the view in 3D has said of it
    mission.start('blank')
    return Editor(mission.page, finger), mission


def between(a, b):
    """A view of two places from close, both above the editing bar."""
    return [(a[0] + b[0]) / 2 - 250, (a[1] + b[1]) / 2], 16


def settle(editor):
    editor.page.evaluate('new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))')


def flight(editor, field, stands, count=None):
    given = {'side': 'blue', 'country': 'CJTF Blue', 'type': 'UH-1H', 'count': count or len(stands), 'player': True,
             'start': 'parkingCold', 'airbaseId': field, **({'stands': stands} if stands else {})}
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


def ringed(editor, place):
    x, y = editor.spot(place)
    return any(abs(box['x'] + box['width'] / 2 - x) < 3 and abs(box['y'] + box['height'] / 2 - y) < 3
               for box in (ring.bounding_box() for ring in editor.page.locator('.mg-free-stand').all()))


def in_3d(editor):
    editor.page.context.set_offline(True)                               # the view then shows the ground of the map alone
    editor.page.locator('.mg-commands [name=view3d]').click()
    editor.page.wait_for_function(READY_3D, timeout=60000)
    editor.page.wait_for_timeout(700)


def tap_in_3d(editor, seen, tool, given):
    """Opens the view in 3D over a place, taps its middle with this tool, closes it; gives the group that this put."""
    page = editor.page
    editor.tool('choose')
    page.evaluate('missionGenerator.session.selection.set(null)')
    editor.look(seen, 18)
    settle(editor)
    in_3d(editor)
    page.evaluate('([tool, given]) => missionGenerator.session.tool.set(tool, given)', [tool, given])
    ids, box = {group['id'] for group in editor.groups()}, page.locator('.mg-3d canvas').bounding_box()
    editor.tap_at(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    page.wait_for_timeout(900)
    [put] = [group for group in editor.groups() if group['id'] not in ids]
    editor.undo()
    page.locator('[name="view3d.close"]').click()
    page.wait_for_timeout(700)
    return put


def test_a_stand_is_touched_and_a_flight_is_dragged_onto_stands(hands):
    editor, mission = hands
    page, at = editor.page, editor.page.evaluate(STANDS, HERZLIYA)
    view = (at['29'], 18)
    occupant = flight(editor, HERZLIYA, ['27'])
    above = {'x': at['33'][0], 'y': at['33'][1]}
    editor.ask('add_flight', side='blue', country='CJTF Blue', type='UH-1H', count=1, player=True, start='air', pos=above,
               route=[{'pos': {'x': above['x'] - 9000, 'y': above['y']}}])
    editor.tool('flight', flown='UH-1H')
    page.evaluate("missionGenerator.session.tool.set('flight', { count: 4 })")
    editor.look(*view)
    settle(editor)
    # from close, a ring on each free stand in sight that takes the aircraft; none from far, none with another tool
    assert rings(editor) == page.evaluate(IN_SIGHT, [[HERZLIYA], 'UH-1H']) > 5
    assert ringed(editor, at['28']) and not ringed(editor, at['27'])      # one in sight is taken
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
        page.mouse.move(*editor.spot(at['33']))                     # over a flight in the air, which a click would choose
        assert page.locator('.mg-next-stand').count() == 0
    said = one_step(editor, lambda: editor.tap(at['28']))
    [first] = [one['id'] for one in editor.groups()[2:]]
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
    assert len(editor.groups()) == 4 and said.startswith(mission.text('tool.flight.standTaken', stand='28'))
    stands = [unit['stand'] for one in editor.groups() if one['route'][0]['airbaseId'] == HERZLIYA for unit in one['units']]
    assert len(set(stands)) == len(stands) == 9 and editor.group(occupant)
    editor.undo()
    # the whole flight, dropped on another stand of its airfield
    lead = editor.group(first)['units'][0]['id']
    said = one_step(editor, lambda: drag_from(editor, ('group', first), view, f'unit {lead}', at['29']))
    assert parked(editor, first) == (HERZLIYA, ['29', '30', '31', '32'])
    assert said.startswith(mission.text('stand.flightMoved', name=editor.group(first)['name'], stands=page.evaluate(
        "new Intl.ListFormat('fr', { type: 'conjunction' }).format(['29', '30', '31', '32'])")))
    # and onto a stand of another airfield, where it then comes back too
    south, north = page.evaluate(STANDS, SOUTH), page.evaluate(STANDS, NORTH)
    home = {'x': south['09'][0] - 9000, 'y': south['09'][1]}
    other = editor.ask('add_flight', side='blue', country='CJTF Blue', type='UH-1H', count=2, player=True, start='parkingCold',
                       airbaseId=SOUTH, stands=['09', '08'],
                       route=[{'pos': home}, {'pos': home, 'type': 'land', 'airbaseId': SOUTH}])['groupId']
    assert [editor.group(other)['route'][i]['airbaseId'] for i in (0, -1)] == [SOUTH, SOUTH]
    lead = editor.group(other)['units'][0]['id']
    seen = between(south['09'], north['14'])
    said = one_step(editor, lambda: drag_from(editor, ('group', other), seen, f'unit {lead}', north['14']))
    field, stands = parked(editor, other)
    assert field == NORTH and stands[0] == '14' and len(stands) == 2
    assert editor.group(other)['route'][-1]['airbaseId'] == NORTH and f'{editor.group(other)["name"]}\u202f: places 14' in said
    assert page.locator('.mg-free-stand').count() == 0
    # in the view in 3D, a tap with this tool means the airfield, as ever, however close the map under it is
    vehicle = {'kind': 'vehicle', 'type': 'Hummer', 'side': 'blue', 'sideByHand': True}
    open_ground = [at['47'][0] + 900, at['47'][1] + 900]
    landed = tap_in_3d(editor, open_ground, 'unit', vehicle)['units'][0]    # where the middle of the view is on the ground
    seen = [at['47'][0] - (landed['x'] - open_ground[0]), at['47'][1] - (landed['y'] - open_ground[1])]     # so, on the stand 47
    put = tap_in_3d(editor, seen, 'flight', {'who': 'players', 'type': 'UH-1H', 'count': 4, 'side': 'blue'})
    usual = flight(editor, HERZLIYA, None, count=4)                      # from the middle of the airfield
    assert parked(editor, usual) == (HERZLIYA, [unit['stand'] for unit in put['units']])

def test_one_aircraft_goes_from_stand_to_stand(hands):
    editor, mission = hands
    page, at = editor.page, editor.page.evaluate(STANDS, SOUTH)
    mine, theirs = flight(editor, SOUTH, ['09', '08']), flight(editor, SOUTH, ['04'])
    first, second = [unit['id'] for unit in editor.group(mine)['units']]
    name, view = editor.group(mine)['name'], (at['08'], 17)
    drag = lambda unit, place, seen=view: drag_from(editor, ('unit', unit), seen, f'unit {unit}', place)
    says = lambda: page.locator('.mg-tool-text').inner_text()
    editor.look(at['08'], 13)
    editor.choose('unit', second)
    settle(editor)
    assert says() == mission.text('choose.parked')                  # from far, a drag takes the whole flight
    for zoom, key in ((17, 'choose.unit.parked'), (13, 'choose.parked'), (17, 'choose.unit.parked')):
        editor.look(at['08'], zoom)
        settle(editor)
        assert says() == mission.text(key)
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
    # the marks of a flight parked where this one cannot stand mean their airfield, not a base that happens to be closer
    damascus = page.evaluate(STANDS, DAMASCUS)
    blue = flight(editor, DAMASCUS, ['020'])
    editor.tool('flight')
    page.evaluate("missionGenerator.session.tool.set('flight', { side: 'red', sideByHand: true, type: 'Mi-8MT', count: 1 })")
    editor.look(damascus['020'], 17)
    settle(editor)
    editor.tap_mark(f'group {blue}')
    settle(editor)
    assert HS20 not in [one['route'][0]['airbaseId'] for one in editor.groups()]
    # a stand under the symbol of its airfield: no ring with the tool, which gives the symbol the click, but a drag takes it
    heli = page.evaluate(STANDS, HC01)
    hands_on = lambda **given: page.evaluate("given => missionGenerator.session.tool.set('flight', given)", given)
    editor.tool('flight')
    hands_on(side='blue', sideByHand=True, type='UH-1H', count=1, who='players')
    editor.look(heli['02'], 18)
    settle(editor)
    assert ringed(editor, heli['01']) and ringed(editor, heli['03']) and not ringed(editor, heli['02'])
    # the AI: no ring where its flight would leave from the air
    hands_on(who='ai')
    settle(editor)
    assert rings(editor) == 2
    hands_on(count=4)
    settle(editor)
    assert rings(editor) == 0
    hands_on(who='players')
    settle(editor)
    assert rings(editor) == 2
    editor.tool('choose')
    pair = flight(editor, HC01, ['01', '03'])
    here = (heli['02'], 18)
    second = editor.group(pair)['units'][1]['id']
    drag_from(editor, ('unit', second), here, f'unit {second}', heli['02'])
    assert parked(editor, pair) == (HC01, ['01', '02'])
    editor.undo()
    lead = editor.group(pair)['units'][0]['id']
    drag_from(editor, ('group', pair), here, f'unit {lead}', heli['02'])
    field, stands = parked(editor, pair)
    assert field == HC01 and stands[0] == '02'
    editor.choose('unit', editor.group(pair)['units'][1]['id'])
    in_3d(editor)
    assert says() == mission.text('choose.unit.alone')
    editor.choose('group', pair)
    settle(editor)
    assert says() == mission.text('choose.parked.in3d')
