"""Settings, triggers and briefing: what is around the groups."""
import pytest

from user import open_miz


@pytest.fixture
def blank(online):
    mission = online().with_terrain()
    mission.start('blank')
    mission.tab('settings')
    mission.unfold()
    return mission


def about(mission):
    return mission.ask('describe_mission')['mission']


def click(mission, name):
    mission.page.locator(f'.mg-panel [name="{name}"]').click()


def test_the_name_the_day_and_the_hour(blank):
    blank.step(lambda: blank.fill('settings.name', 'Vallée'), 'op.title')
    blank.step(lambda: blank.fill('settings.date', '1987-03-02'), 'op.date')
    blank.step(lambda: blank.fill('settings.time', '18:45'), 'op.date')
    said = about(blank)
    assert (said['title'], said['date'], said['startS']) == ('Vallée', '1987-03-02', 18 * 3600 + 45 * 60)


def test_the_weather_simple_or_from_a_preset(blank):
    sky = lambda: about(blank)['weather']
    blank.step(lambda: click(blank, 'weather.sky=overcast'), 'op.weather')
    simple, name = sky()['preset'], blank.field('weather.preset').locator('b')
    click(blank, 'weather.mode=preset')
    assert name.inner_text() == 'Couvert 2'
    click(blank, 'weather.preset')
    other = blank.page.get_by_role('radio', name='Fragmentés 1')
    blank.step(other.click, 'op.weather')
    assert sky()['preset'] not in (None, simple) and name.inner_text() == 'Fragmentés 1'
    blank.step(lambda: blank.fill('wind.0.speed', 10), 'op.weather')
    blank.step(lambda: blank.fill('wind.0.from', 270), 'op.weather')
    wind = sky()['groundWind']
    assert (wind['fromDeg'], wind['speedKmh']) == (270, pytest.approx(18.52, abs=.1))
    blank.step(lambda: blank.fill('weather.temperature', -4), 'op.weather')
    assert sky()['temperatureC'] == -4
    blank.fill('weather.temperature', 400)
    assert blank.field('weather.temperature').get_attribute('aria-invalid') == 'true' and sky()['temperatureC'] == -4
    for name in ('fog', 'dust'):
        blank.step(lambda name=name: blank.field(f'weather.{name}').set_checked(True), 'op.weather')
    assert not blank.field('weather.fog').is_checked()


def test_a_country_and_an_airfield_change_sides(blank):
    lists = blank.options('sides.which')
    assert list(lists)[0] == blank.text('side.blue') and blank.field('sides.which').input_value() in lists[blank.text('side.blue')]
    neutral = blank.ask('list_airbases', side='neutrals', limit=1)['airbases'][0]
    blank.choose('bases.which', str(neutral['id']))
    assert [blank.field(f'bases.{side}').count() for side in ('blue', 'red', 'neutrals')] == [1, 1, 0]       # it is neutral already
    blank.choose('sides.which', 'France')
    blank.step(lambda: click(blank, 'sides.red'), 'op.sides')
    countries = blank.page.locator('.mg-countries')
    assert 'France' in countries.nth(1).inner_text() and 'France' not in countries.nth(0).inner_text()
    assert blank.field('sides.which').input_value() == 'France'
    base = blank.ask('list_airbases', limit=1)['airbases'][0]
    blank.choose('bases.which', str(base['id']))
    blank.step(lambda: click(blank, 'bases.blue'), 'op.sides')
    assert base['name'] in countries.nth(2).inner_text()
    blank.ask('add_group', side='red', country='France', pos={'x': 40400, 'y': 7600}, units=[{'type': 'Leclerc'}])
    blank.unfold()
    blank.choose('sides.which', 'France')
    click(blank, 'sides.blue')
    assert blank.page.locator('.mg-panel [role=alert]:visible').inner_text()


def test_the_triggers_of_a_file_are_read_in_plain_words(online, small_miz):
    mission = online()
    open_miz(mission, small_miz())
    mission.tab('triggers')
    mission.unfold()
    triggers = mission.ask('list_objects', kind='trigger')['items']
    text = mission.page.locator('.mg-panel').inner_text()
    assert triggers and all(trigger['name'] in text for trigger in triggers)
    assert mission.text('triggers.then') in text and 'undefined' not in text and 'null' not in text


def test_a_line_of_the_briefing_is_corrected_where_it_is_and_given_back(online):
    mission = online().with_terrain().draw('TIR-1')
    page = mission.page
    mission.tab('briefing')
    line = lambda: page.locator('.mg-line').nth(2)
    name, written = line().get_attribute('name'), line().inner_text()

    def correct(text):
        line().click()
        page.locator('.mg-briefing textarea').fill(text)
        mission.in_panel('briefing.save').click()
    mission.step(lambda: correct('À vue <b>, sans radio'), 'op.correct')
    assert line().inner_text() == 'À vue <b>, sans radio' and line().get_attribute('name') == name
    assert page.locator('.mg-corrected').count() == 1
    mission.step(lambda: mission.in_panel('briefing.giveBack').click(), 'op.correct')
    assert line().inner_text() == written and page.locator('.mg-corrected').count() == 0
    line().click()
    page.locator('.mg-briefing textarea').fill('Rien')
    page.keyboard.press('Escape')
    assert line().inner_text() == written


def test_the_briefing_tells_no_more_than_what_the_players_may_know(online):
    mission = online().with_terrain().draw('TIR-1')
    page, said = mission.page, []
    mission.tab('briefing')
    for level in ('none', 'known', 'exact'):
        page.evaluate('intel => missionGenerator.setWork({ intel })', level)
        said.append(page.locator('.mg-briefing').inner_text())
    assert len(set(said)) == len(said)
