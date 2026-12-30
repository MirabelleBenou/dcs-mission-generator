"""The frequency of a flight on the screen: the channel of its players follows it, and nothing else of the flight changes."""


def test_the_channel_follows_the_flight_the_check_puts_it_back_and_its_way_takes_as_long_as_before(online):
    mission = online().with_terrain()
    page = mission.page
    mission.start('generate')
    mission.order('TIR-1')
    mission.field('order.compose.supported').click()              # who flies with others waits for them on the ground
    mission.button('order.generate').click()
    page.wait_for_function('missionGenerator.store')
    flight = next(one for one in mission.ask('list_objects', kind='group', limit=200)['items'] if one['category'] == 'helicopter')['id']
    route = page.locator('.mg-panel .mg-why li').first

    def open_flight():
        mission.select('group', flight)
        mission.edit()
        mission.tab('mission')
        mission.unfold()

    open_flight()
    before = route.inner_text()
    assert 'min de vol' in before and 'au sol' in before
    mission.step(lambda: mission.fill('radio.flight', '251,5'), 'op.frequency')
    mission.unfold()
    assert mission.field('radio.1.1.mhz').input_value() == '251,5'
    assert route.inner_text() == before

    # what the user sets himself stays, and is said
    mission.fill('radio.1.1.mhz', '140')
    mission.fill('radio.flight', '260')
    mission.unfold()
    assert mission.field('radio.1.1.mhz').input_value() == '140'
    mission.select_nothing()
    mission.unfold()
    said = page.locator('.mg-checks .mg-wrong', has_text=mission.texts['check.CHANNEL_APART'])
    assert '260 MHz' in said.inner_text().replace('\u202f', ' ').replace('\xa0', ' ')
    mission.step(lambda: page.locator('[name="check.fix.CHANNEL_APART"]').click(), 'op.fix')
    mission.unfold()
    assert said.count() == 0
    open_flight()
    assert mission.field('radio.1.1.mhz').input_value() == '260'
