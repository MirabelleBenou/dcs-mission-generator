"""A flight on the deck of a ship: what the page answers when its aircraft, or the ship, is changed for one that does not go there."""

SEA = {'x': 20000, 'y': -60000}


def test_a_deck_that_does_not_take_the_aircraft_is_said_with_the_way_to_another_base(online):
    mission = online().with_terrain()
    mission.start('blank')
    mission.edit()
    page = mission.page
    added = mission.run('add_ships', {'side': 'blue', 'country': 'USA', 'pos': SEA, 'units': [{'type': 'Stennis'}]})
    [deck] = added['unitIds']
    flight = mission.run('add_flight', {
        'side': 'blue', 'country': 'USA', 'type': 'FA-18C_hornet', 'count': 2, 'player': True, 'start': 'parkingCold', 'padId': deck,
        'route': [{'pos': {'x': 40000, 'y': -40000}}, {'pos': SEA, 'type': 'land', 'padId': deck}]})['groupId']

    said, change = page.locator('.mg-panel'), page.get_by_role('button', name=mission.text('list.unposed.change'))
    mission.select('group', flight)
    mission.unfold()
    mission.choose('flight.type', 'F-15C')
    assert mission.text('refusal.WRONG_PAD.deck') in said.inner_text()
    assert [unit['type'] for unit in mission.group(flight)['units']] == ['FA-18C_hornet'] * 2

    # from the ship, the button leads to the flight that is in the way, and to its base
    mission.select('unit', deck)
    mission.unfold()
    mission.choose('unit.type', 'PERRY')
    assert 'ne prend pas cet appareil' in said.inner_text()
    change.click()
    page.wait_for_function("document.activeElement?.closest('.mg-field')?.querySelector('[name=\"start.base\"]')")
    assert mission.chosen()['id'] == flight
