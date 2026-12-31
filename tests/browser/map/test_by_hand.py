"""What a tool keeps from one sort of unit to the other, and what the page says of a ship, of a search and of a support."""
from editor import FIELD, SEA, TEXTS


def options(desk):
    page = desk.page.locator('.mg-tool-options')
    return page.locator('[name=tool-count]').input_value(), page.locator('[name=tool-type]').input_value()


def take_type(desk, type):
    desk.page.locator('.mg-tool-options [name=tool-type]').evaluate("""(list, value) => {
      list.value = value;
      list.dispatchEvent(new Event('change', { bubbles: true }));
    }""", type)


def search(desk, typed):
    """The open list of the types of the unit tool, with what is typed in it."""
    desk.page.locator('.mg-tool-options .mg-field', has=desk.page.locator('[name=tool-type]')).locator('button').first.click()
    desk.page.locator('.tbm-panel input').first.fill(typed)
    return desk.page.locator('.tbm-panel')


def test_the_number_of_tanks_is_not_that_of_the_ships(desk):
    desk.tool('unit')
    assert options(desk) == ('4', 'T-72B')
    take_type(desk, 'PERRY')
    assert options(desk) == ('1', 'PERRY')
    desk.page.locator('.mg-tool-options [name="tool-count+"]').click()
    take_type(desk, 'T-55')
    assert options(desk) == ('4', 'T-55')
    take_type(desk, 'LHA_Tarawa')
    assert options(desk) == ('2', 'LHA_Tarawa')


def test_a_radar_aircraft_found_among_the_units_goes_to_the_side_that_has_it(desk):
    desk.tool('unit')
    panel = search(desk, 'AWACS')
    assert panel.locator('.mg-elsewhere button').count()
    assert TEXTS['search.nothingAtAll'].rstrip('.') not in panel.inner_text()
    panel.locator('.mg-elsewhere button', has_text='E-3A').click()
    assert desk.tool_in_hand() == 'flight'
    assert desk.page.evaluate('missionGenerator.session.tool.get().options.side') == 'blue'


def test_a_helicopter_that_nobody_saw_on_a_ship_is_said_as_it_is_put(desk):
    desk.ask('add_ships', side='blue', country='USA', pos={'x': SEA[0], 'y': SEA[1]}, units=[{'type': 'PERRY'}])
    desk.tool('flight', flown='UH-1H')
    desk.page.locator('.mg-tool-options [name=tool-count]').fill('4')
    desk.page.locator('.mg-tool-options [name=tool-count]').press('Tab')
    desk.look(SEA, 13)
    desk.tap(SEA)
    assert desk.message() == 'Places libres sur ce navire\u202f: 2. Appareils à poser\u202f: 4.'
    desk.page.locator('.mg-tool-options [name=tool-count]').fill('1')
    desk.page.locator('.mg-tool-options [name=tool-count]').press('Tab')
    desk.tap(SEA)
    assert 'Personne n’a encore vu DCS poser ce type' in desk.message()


def test_who_can_refuel_keeps_its_title_when_there_is_nobody(desk):
    tanker = desk.ask('add_support', side='blue', country='CJTF Blue', type='KC-135', **{'from': {'x': FIELD[0], 'y': FIELD[1]}})
    desk.choose('group', tanker['groupId'])
    head = desk.page.locator('[data-fold="group.support"] .ui-fold-head').first
    if head.get_attribute('aria-expanded') == 'false':
        head.click()
    text = desk.page.locator('[data-fold="group.support"]').first.inner_text().casefold()
    assert TEXTS['support.clients'].casefold() in text and TEXTS['support.clients.none'].casefold() in text
