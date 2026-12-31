"""The weather in the settings: the sky, the wind that one wants on the base, the fog, the centres of a dynamic weather, the sun."""
import re
import zipfile

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from user import open_miz

KT = 1.852


@pytest.fixture
def settings(online):
    """settings(width, …): the page on its settings, with a new mission; `draw`: a flight of players on a base, or on `base`."""
    def run(*size, draw=False, base=None, **options):
        mission = online(*size, **options)
        if draw:
            mission.start('generate')
            mission.with_terrain().order('TIR-1')
            if base:
                mission.choose('order.base.0', mission.field('order.base.0').locator('option', has_text=base).first.get_attribute('value'))
            mission.button('order.generate').click()
            mission.page.wait_for_function('missionGenerator.store')
        else:
            mission.with_terrain().start('blank')
        mission.tab('settings')
        mission.unfold()
        return mission
    return run


def weather(mission):
    """What `set_weather` answers of the weather, to an operation that changes nothing."""
    return mission.page.evaluate("missionGenerator.store.run('set_weather', {}).weather")


def click(mission, name):
    mission.field(name).click()


def step(mission, gesture):
    """One gesture is one step of undo. On a phone, the buttons that undo are on the map."""
    if mission.page.locator('.mg-commands').is_visible():
        return mission.step(gesture, 'op.weather')

    def then_to_the_map():
        gesture()
        mission.tab('map')
    mission.step(then_to_the_map, 'op.weather')
    mission.tab('settings')


def touch(mission, name):
    mission.field(name).tap()


def number(mission, name):
    return float(mission.field(name).input_value())


def note(mission):
    return mission.page.locator('.mg-section[data-fold="settings.weather"]').inner_text().replace('\u202f', ' ').replace('\u00a0', ' ')


def field_between(mission, low, high):
    """An airfield whose altitude is between two others: its id, its name, its altitude."""
    return mission.page.evaluate("""([low, high]) => {
      const { terrain } = missionGenerator;
      const { id, name, altitude } = terrain.airfields.map(({ id, name, x, y }) => ({ id, name, altitude: terrain.altitudeM({ x, y }) }))
        .find(field => field.altitude > low && field.altitude < high);
      return { id, name, altitude: Math.round(altitude) };
    }""", [low, high])


def test_the_wind_that_one_wants_on_the_base(settings):
    mission = settings()
    click(mission, 'weather.mode=preset')
    field = field_between(mission, 600, 900)
    mission.choose('wind.field', str(field['id']))
    step(mission, lambda: mission.fill('wind.0.speed', 12))
    step(mission, lambda: mission.fill('wind.0.from', 270))
    ground = lambda: weather(mission)['winds'][0]
    assert (number(mission, 'wind.0.from'), number(mission, 'wind.0.speed')) == (270, 12)
    assert ground()['speedKmh'] < 12 * KT / 1.3 and field['name'] in note(mission) and str(field['altitude']) in note(mission)
    # another wind at 2000 m does not change that of the base; its setting does
    step(mission, lambda: mission.fill('wind.2000.speed', 45))
    assert (number(mission, 'wind.0.from'), number(mission, 'wind.0.speed')) == (270, 12)
    click(mission, 'wind.way=dcs')
    setting = number(mission, 'wind.0.speed')
    assert setting == pytest.approx(ground()['speedKmh'] / KT, abs=.51) and setting <= 9
    step(mission, lambda: mission.fill('wind.0.speed', 12))
    assert ground()['speedKmh'] == pytest.approx(12 * KT, abs=.01)
    click(mission, 'wind.way=base')
    assert number(mission, 'wind.0.speed') > 14
    before = ground()
    mission.fill('wind.0.speed', 500)
    assert mission.field('wind.0.speed').get_attribute('aria-invalid') == 'true' and ground() == before


def test_on_a_high_base_the_wind_of_2000_metres_is_set_with_it(settings):
    mission = settings()
    click(mission, 'weather.mode=preset')
    mission.choose('wind.field', str(field_between(mission, 1300, 1600)['id']))
    step(mission, lambda: mission.fill('wind.0.speed', 15))
    assert number(mission, 'wind.0.speed') == 15 and 15 < number(mission, 'wind.2000.speed') < 18
    assert mission.text('weather.wind.high').replace('\u00a0', ' ') in note(mission)
    step(mission, lambda: mission.fill('wind.2000.speed', 30))    # the wind of the base follows
    assert number(mission, 'wind.2000.speed') == 30 and number(mission, 'wind.0.speed') > 18


@pytest.mark.parametrize('size', [(390, 844), (1024, 768), (1440, 900)])
def test_what_the_players_are_told_is_the_wind_of_their_base(settings, size):
    # by the sea, where the wind of the base is the lowest layer of the weather: on a high base, the two are not quite the same
    mission = settings(*size, draw=True, base='Hariri', touch=size[0] == 390)
    click(mission, 'weather.mode=preset')
    step(mission, lambda: mission.fill('wind.0.speed', 22))
    step(mission, lambda: mission.fill('wind.0.from', 240))
    assert mission.text('warning.WIND_STRONG') in mission.page.locator('.mg-panel .mg-warnings').inner_text()
    step(mission, lambda: mission.fill('wind.2000.speed', 30))
    turns = mission.text('warning.WIND_TURNS.low', deg=60)
    assert turns in mission.page.locator('.mg-panel .mg-warnings').inner_text()
    mission.tab('briefing')
    said = mission.page.locator('.mg-briefing').inner_text().replace('\u00a0', ' ')
    assert re.search(r'souffle de 240°, 22 kt', said), said


@pytest.mark.parametrize('language, name', [('fr', 'Couvert et pluie 1'), ('en', 'Overcast And Rain 1')])
def test_each_preset_has_a_sky_of_its_own_named_in_the_language(settings, language, name):
    mission = settings(language=language)
    click(mission, 'weather.mode=preset')
    click(mission, 'weather.preset')
    skies = mission.page.evaluate("""() => [...document.querySelectorAll('.mg-skies button')].map(tile => ({ name: tile.name,
      said: tile.querySelector('b').textContent, sky: tile.querySelector('svg').innerHTML, sun: Boolean(tile.querySelector('.mg-sky-sun')),
      rain: Boolean(tile.querySelector('.mg-sky-rain')) }))""")
    assert len({sky['sky'] for sky in skies}) == len({sky['said'] for sky in skies}) == 35
    assert [sky['said'] for sky in skies if sky['name'] == 'preset=RainyPreset1'] == [name]
    assert sum(sky['rain'] for sky in skies) == 7 and not any(sky['rain'] and sky['sun'] for sky in skies)
    assert mission.page.locator('.mg-window img').count() == 0


def test_the_sky_is_picked_by_its_drawing_with_the_keyboard(settings):
    mission = settings()
    click(mission, 'weather.mode=preset')
    keys = mission.page.keyboard
    mission.field('weather.preset').focus()
    keys.press('Enter')
    window = mission.page.locator('.mg-window')
    assert window.get_by_role('radio').count() == 35 and window.locator('svg.mg-sky-picture').count() == 35
    assert window.get_by_role('radio', checked=True).evaluate('tile => tile === document.activeElement')

    def pick():
        for _ in range(4):
            keys.press('ArrowRight')
        keys.press('Enter')
    pick()
    assert weather(mission)['preset'] == 'Preset4' and window.count() == 0
    assert mission.page.evaluate('document.activeElement.name') == 'weather.preset'
    low, high = 1260, 2520
    step(mission, lambda: mission.fill('weather.base', high))
    mission.fill('weather.base', low - 1)
    assert mission.field('weather.base').get_attribute('aria-invalid') == 'true' and weather(mission)['cloudBaseM'] == high
    click(mission, 'weather.preset')
    keys.press('Escape')
    assert weather(mission)['preset'] == 'Preset4'
    click(mission, 'weather.preset')
    step(mission, window.get_by_role('radio').first.click)
    assert weather(mission)['preset'] is None


def test_a_fog_that_lifts_or_that_dcs_makes(settings):
    mission = settings(390, 844, touch=True)
    touch(mission, 'weather.mode=preset')
    step(mission, lambda: touch(mission, 'weather.fog'))
    step(mission, lambda: touch(mission, 'weather.addMoment'))
    step(mission, lambda: mission.fill('weather.after.0', 45))
    step(mission, lambda: mission.fill('weather.visibility.0', 5000))
    assert weather(mission)['fog'] == {'visibilityM': 1500, 'thicknessM': 150,
                                       'later': [{'atS': 2700, 'visibilityM': 5000, 'thicknessM': 150}]}
    step(mission, lambda: touch(mission, 'weather.remove.0'))
    assert 'later' not in weather(mission)['fog']
    step(mission, lambda: touch(mission, 'weather.fogWay=auto'))
    assert weather(mission)['autoFog'] and mission.field('weather.visibility').count() == 0
    step(mission, lambda: touch(mission, 'weather.dust'))
    now = weather(mission)
    assert (now['fog'], now['autoFog'], now['dust']) == (None, False, {'visibilityM': 1000})
    assert mission.text('weather.notBoth') in mission.said


def drag(mission, name, right, down):
    """Takes a mark of the chart by its middle and lets it go further, with the mouse or a finger."""
    page, mark = mission.page, mission.field(name)
    mark.scroll_into_view_if_needed()
    box = mark.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    if page.evaluate('navigator.maxTouchPoints') == 0:
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + right / 2, y + down / 2)
        page.mouse.move(x + right, y + down)
        return page.mouse.up()
    finger = page.context.new_cdp_session(page)
    for kind, points in (('touchStart', [(x, y)]), ('touchMove', [(x + right / 2, y + down / 2)]), ('touchMove', [(x + right, y + down)]),
                         ('touchEnd', [])):
        finger.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': a, 'y': b} for a, b in points]})


@pytest.mark.parametrize('size', [(390, 844), (1024, 768), (1440, 900)])
def test_a_weather_that_dcs_makes_from_centres(settings, size):
    mission = settings(*size, touch=size[0] == 390)
    centres = lambda: weather(mission)['centres']
    step(mission, lambda: click(mission, 'weather.mode=dynamic'))
    assert mission.field('wind.0.speed').count() == 0 and mission.field('centre.0.remove').is_disabled()
    first = centres()[0]
    step(mission, lambda: drag(mission, 'centre.0', 60, 40))
    moved = centres()[0]
    per_pixel = 3000000 / mission.page.locator('.mg-chart').evaluate('chart => chart.clientWidth')
    assert moved['x'] == pytest.approx(first['x'] - 40 * per_pixel, abs=4000)
    assert moved['y'] == pytest.approx(first['y'] + 60 * per_pixel, abs=4000)
    mission.field('centre.0').focus()
    step(mission, lambda: mission.page.keyboard.press('ArrowUp'))
    assert centres()[0]['x'] == moved['x'] + 50000
    mission.field('centre.0').focus()
    mission.page.keyboard.press('ArrowLeft')
    mission.page.keyboard.press('ArrowLeft')                      # the centre that moved still has the focus
    assert centres()[0]['y'] == pytest.approx(moved['y'] - 100000, abs=1)
    step(mission, lambda: click(mission, 'weather.addCentre'))
    assert [centre['kind'] for centre in centres()] == ['low', 'high']
    step(mission, lambda: mission.choose('centre.1.toward', '4'))
    step(mission, lambda: mission.fill('centre.1.away', 700))
    step(mission, lambda: mission.fill('centre.1.force', 9))
    step(mission, lambda: mission.fill('centre.1.reach', 600))
    second = centres()[1]
    assert (second['hpa'], second['radiusM']) == (9, 600000) and second['x'] == pytest.approx(-720000, abs=200)
    assert mission.field('centre.1').get_attribute('title') == mission.text(
        'weather.centre.name', kind=mission.text('weather.centre.high'), number=2, km=700, toward=mission.text('weather.toward.4'))
    step(mission, lambda: mission.choose('centre.1.kind', 'low'))
    step(mission, lambda: click(mission, 'centre.0.remove'))
    assert [centre['hpa'] for centre in centres()] == [9]
    step(mission, lambda: click(mission, 'weather.mode=preset'))
    assert not weather(mission)['dynamic'] and mission.field('weather.preset').is_visible()


def test_to_touch_a_centre_does_not_move_it(settings):
    mission = settings()
    click(mission, 'weather.mode=dynamic')
    before = weather(mission)['centres']
    drag(mission, 'centre.0', 2, 1)
    assert weather(mission)['centres'] == before


def test_the_sun_at_the_hour_of_the_mission(settings):
    mission = settings()
    line = lambda: mission.page.locator('.mg-section[data-fold="settings.date"] .mg-note').inner_text().replace('\u00a0', ' ')
    mission.fill('settings.date', '1986-12-21')
    mission.fill('settings.time', '12:00')
    where = mission.text('sun.map')
    assert re.fullmatch(rf'Soleil {where} : lever à 7 h \d\d, coucher à 17 h \d\d\.', line()), line()
    mission.fill('settings.time', '05:00')
    assert mission.text('sun.night') in line()


def test_a_file_whose_dynamic_weather_has_no_centre_takes_one(online, small_miz, tmp_path):
    path = tmp_path / 'sans-centre.miz'
    with zipfile.ZipFile(small_miz()) as source, zipfile.ZipFile(path, 'w') as target:
        for name in source.namelist():
            text = source.read(name).decode('utf-8')
            target.writestr(name, text.replace('["atmosphere_type"] = 0', '["atmosphere_type"] = 1') if name == 'mission' else text)
    mission = online()
    open_miz(mission, path)
    mission.with_terrain().tab('settings')
    mission.unfold()
    assert weather(mission)['centres'] == [] and mission.page.locator('.mg-pressure').count() == 0
    step(mission, lambda: click(mission, 'weather.addCentre'))
    assert [centre['kind'] for centre in weather(mission)['centres']] == ['low']


def test_to_look_at_the_weather_of_a_file_writes_nothing(online, small_miz):
    mission = online()
    open_miz(mission, small_miz())
    mission.with_terrain().tab('settings')
    mission.unfold()
    for name in ('weather.mode=preset', 'wind.way=dcs', 'wind.way=base', 'weather.mode=simple', 'weather.mode=preset'):
        click(mission, name)
    assert not mission.page.evaluate('missionGenerator.store.canUndo')


def screens(mission):
    """Every state of the section, one after the other."""
    yield 'simple'
    click(mission, 'weather.mode=preset')
    mission.fill('wind.0.speed', 22)
    mission.fill('wind.2000.speed', 30)
    mission.fill('wind.2000.from', 90)
    yield 'preset'
    click(mission, 'weather.preset')
    yield 'skies'
    mission.page.locator('.mg-window [name="preset=Preset22"]').click()
    click(mission, 'wind.way=dcs')
    click(mission, 'weather.fog')
    click(mission, 'weather.addMoment')
    yield 'fog'
    click(mission, 'weather.mode=dynamic')
    click(mission, 'weather.addCentre')
    yield 'centres'


@pytest.mark.parametrize('language', ['fr', 'en'])
@pytest.mark.parametrize('width', [360, 390, 1024, 1440])
def test_nothing_overflows_and_every_text_is_readable(settings, width, language):
    mission, wrong = settings(width, 844, draw=True, language=language, touch=width < 768), {}
    for screen in screens(mission):
        if small := mission.page.evaluate(SMALL_TARGETS):
            wrong.setdefault(str(small[:4]), []).append(screen)
        for theme in THEMES:
            set_theme(mission.page, theme)
            for found in mission.page.evaluate(OVERFLOW) + mission.page.evaluate(CONTRAST):
                wrong.setdefault(found, []).append(f'{theme}, {screen}')
    assert not wrong, '\n'.join(f'{found}: {len(places)} times, first in {places[0]}' for found, places in wrong.items())
