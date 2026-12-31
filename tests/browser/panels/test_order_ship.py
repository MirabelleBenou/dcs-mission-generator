"""« Base » in the order: a ship can be chosen with none in the mission, the draw puts it at sea, and the map shows those that take one."""
import pytest

SEA = {'x': 20000, 'y': -60000}
FLEET = 'fleet nato-amphibious-group'


def ordered(mission, side='blue', type='Mi-24P', count=4):
    """The order open on its first flight, with its base unfolded."""
    mission.with_terrain()
    mission.start('generate', {'type': type, 'count': count, 'side': side, 'period': 'coldWar'})
    mission.unfold()
    return mission


def open_base(mission):
    """Opens the list of the bases, as a finger does; its buttons, by category."""
    page = mission.page
    page.locator('.mg-field:has([name="order.base.0"]) button').first.click()
    page.wait_for_selector('.mg-cats')
    return {name: page.locator(f'.mg-cats [data-category="{name}"]').last for name in ('field', 'deck', 'pad')}


def test_ships_are_offered_without_any_in_the_mission(online):
    mission = ordered(online(800, 1090, touch=True))
    buttons = open_base(mission)
    assert buttons['deck'].is_enabled() and buttons['pad'].is_disabled()
    # the browser gives 43.99998 for 44 when the list opens between two pixels
    box = buttons['deck'].bounding_box()
    assert round(box['height'], 2) >= 44 and round(box['width'], 2) >= 44
    buttons['deck'].click()
    shown = mission.options('order.base.0')[mission.text('order.base.fleets')]
    # for a helicopter, also the other ships where one was seen to stand, alone
    others = {f'fleet ship:{type_} alone' for type_ in ('CVN_71', 'ara_vdm', 'hms_invincible')}
    assert set(shown.values()) == {f'fleet nato-carrier-group{end}' for end in ('', ' alone')} | {FLEET, f'{FLEET} alone'} | others
    assert mission.text('order.base.decks') not in mission.options('order.base.0')
    # then those of another time or of another side, with their years; never a deck where DCS put none of these helicopters
    other = mission.options('order.base.0')[mission.text('order.base.otherFleets')]
    assert {'fleet east-carrier-group', 'fleet ship:KUZNECOW alone', 'fleet ship:Stennis alone'} <= set(other.values())
    assert not {f'fleet ship:{type_} alone' for type_ in ('Essex', 'PERRY', 'LHA_Tarawa', 'Forrestal')} & set(other.values())
    reasons = [mission.texts[f'order.ship.why.{code}'].split('{')[0] for code in ('since', 'until', 'side', 'nobody')]
    assert all(label.endswith(')') and any(reason in label for reason in reasons) for label in other)
    alone = {value: label for label, value in other.items()}
    assert alone['fleet ship:VINSON alone'].endswith(f"seul ({mission.text('order.ship.why.nobody')})")


def test_the_draw_puts_the_ship_and_the_flight_leaves_from_it(online):
    mission = ordered(online())
    mission.choose('order.base.0', f'{FLEET} alone')
    mission.unfold()
    assert '15 km' in mission.page.locator('.mg-shipbase').inner_text()
    assert mission.field('order.rescue.0').is_checked()
    mission.button('order.generate').click()
    mission.page.wait_for_function("missionGenerator.store?.state.meta.generator?.summary")
    flight = mission.page.evaluate("""() => {
      const { state } = missionGenerator.store, { order, summary } = state.meta.generator;
      const slots = Object.values(state.meta.groups).map(one => one.slot);
      return { ship: order.form.flights[0].ship, base: summary.base.airfieldId, slots };
    }""")
    assert flight['ship'] == {'template': 'nato-amphibious-group', 'alone': True, 'rescue': True}
    assert flight['base'] < 0 and 'fleet' in flight['slots']


def test_a_ship_of_another_time_can_be_chosen_and_the_page_says_that_it_is(online):
    mission = ordered(online(), side='red')
    assert mission.text('order.base.fleets') not in mission.options('order.base.0')
    [(label, value), *_] = mission.options('order.base.0')[mission.text('order.base.otherFleets')].items()
    assert value == 'fleet east-carrier-group' and '1991' in label
    assert mission.field('order.base.0').locator(f'option[value="{value}"]').is_enabled()
    mission.choose('order.base.0', value)
    mission.unfold()
    why = label[label.rindex(', ') + 2:-1] if ', ' in label else label[label.rindex('(') + 1:-1]
    note = mission.text('order.ship.other', why=why)
    assert why.endswith('1991') and note in mission.page.locator('.mg-shipbase').inner_text()
    mission.button('order.generate').click()
    mission.page.wait_for_function("missionGenerator.store?.state.meta.generator?.summary")
    drawn = mission.page.evaluate("missionGenerator.store.state.meta.generator")
    assert drawn['summary']['base']['airfieldId'] < 0
    assert 'SHIP_OF_OTHER_YEARS' in [one['code'] for one in drawn['refused']]


@pytest.mark.parametrize('type, rings', [('Mi-24P', 1), ('F-15C', 0)])
def test_the_ships_that_take_the_aircraft_in_hand_stand_out(online, type, rings):
    mission = online().with_terrain()
    mission.start('blank')
    mission.edit()
    for i, ship in enumerate(['LHA_Tarawa', 'PERRY']):
        put = mission.run('add_ships', {'side': 'blue', 'country': 'CJTF Blue', 'pos': {'x': SEA['x'] + 2000 * i, 'y': SEA['y']},
                                        'units': [{'type': ship}]})
    mission.page.evaluate('id => missionGenerator.session.show({ kind: "group", id })', put['groupId'])
    mission.page.evaluate("""type => missionGenerator.session.tool.set('flight', { side: 'blue', type, count: 2, who: 'players' })""", type)
    mission.page.wait_for_timeout(1000)
    seen = mission.page.locator('.mg-takes b')
    assert seen.count() == rings
    if rings:
        assert seen.inner_text() == '6+'
