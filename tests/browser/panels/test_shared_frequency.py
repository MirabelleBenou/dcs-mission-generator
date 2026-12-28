"""The frequency that the players share, on the screen: one touch puts back what somebody took out of a channel."""
from user import draw_together


def test_the_briefing_no_longer_tells_a_frequency_that_a_flight_has_lost_until_the_check_gives_it_back(online):
    mission = online().with_terrain()
    page = mission.page
    draw_together(mission)                                            # players fly them all
    team = page.evaluate('missionGenerator.store.state.meta.generator.summary.package')
    mhz, lost = team['commonMhz'], team['flights'][1]['name']
    said = f'{mhz:.3f}'.replace('.', ',') + ' MHz'

    def told():
        mission.tab('briefing')
        lines = [line.replace('\u00a0', ' ') for line in page.locator('.mg-line').all_inner_texts()]
        return [line for line in lines if line.startswith('Fréquence commune')]

    assert len(told()) == 1 and said in told()[0]
    flight = next(one for one in mission.ask('list_objects', kind='group', limit=200)['items'] if one['name'] == lost)['id']
    mission.select('group', flight)
    mission.edit()
    mission.tab('mission')
    mission.unfold()
    mission.fill('radio.1.2.mhz', '251')
    assert told() == []

    mission.select_nothing()
    mission.tab('mission')
    mission.unfold()
    check = page.locator('.mg-checks .mg-wrong', has_text=mission.texts['check.NO_COMMON_FREQUENCY'])
    assert lost in check.inner_text()
    back = page.locator('[name="check.fix.NO_COMMON_FREQUENCY"]')
    assert back.inner_text() == mission.text('check.NO_COMMON_FREQUENCY.fix', name=lost)
    mission.step(back.click, 'op.fix')
    mission.unfold()
    assert check.count() == 0
    assert said in told()[0]
