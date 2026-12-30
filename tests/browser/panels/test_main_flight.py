"""« Vol principal »: whoever makes the mission has nothing to choose, and the device remembers the mission, never the aircraft."""
import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme

BOTH = pytest.mark.parametrize('width, touch', [(390, True), (1440, False)])
FLOWN = [('F-14B', 'cap', 'blue', 'modern'), ('SA342M', 'support', 'blue', 'coldWar'), ('AJS37', 'strike', 'red', 'modern')]


def generate(mission):
    return mission.page.locator('[name=generate]:visible')


def coming(mission):
    """The roles of those who come, and in what."""
    flights = mission.page.locator('.mg-panel [data-fold^="order.flight."] .ui-sum').all_inner_texts()
    return [line.replace('\u00a0', ' ') for line in flights]


def said(mission):
    """What the first section says once folded: kind, side, period, length."""
    return mission.summary('order.mission')


def open_order(mission):
    """The order of the last draw, to change it."""
    mission.field('order.seed').wait_for(state='detached')
    if not mission.page.locator('.mg-panel').is_visible():
        mission.tab('mission')
    mission.unfold()                                                  # the draw is folded when it has nothing to say
    mission.in_panel('list.changeOrder').click()


@BOTH
def test_the_first_visit_generates_at_once(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    page, press = mission.page, lambda button: button.tap() if touch else button.click()
    mission.start('generate', flown=None)
    folds = page.locator('.mg-panel [data-fold]').evaluate_all('list => list.map(one => one.dataset.fold)')
    order = [f'order.{name}' for name in ('mission', 'main', 'flights', 'objective', 'enemy', 'seed')]
    assert [name for name in folds if name in order] == order
    assert said(mission) == 'Frappe, bleu, guerre froide, 90 min' and mission.field('order.type.0').input_value() == ''
    assert mission.summary('order.main').replace('\u00a0', ' ') == '2 × au choix du tirage (joueurs)'
    assert not any(mission.field(f'order.compose.{name}').is_disabled() for name in ('alone', 'supported', 'full'))
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    press(mission.field('order.compose.full'))
    assert [line.split(' (')[-1] for line in coming(mission)] == ['CAP, IA)', 'SEAD, IA)']
    mission.order('FIRST-1')
    assert generate(mission).inner_text() == mission.text('order.generate')
    press(generate(mission))
    page.wait_for_function('missionGenerator.store')
    [first, *others] = page.evaluate('missionGenerator.store.state.meta.generator.order.players.flights')
    assert first['role'] == 'strike' and 'crew' not in first and len(others) == 2
    # its card says what was drawn, and it can go back to the draw
    drawn = page.evaluate('missionGenerator.store.state.meta.generator.order.form.flights[0]')
    open_order(mission)
    assert mission.field('order.type.0').input_value() == drawn['type'] and drawn['cast']
    assert mission.field('order.compose.full').get_attribute('aria-pressed') == 'true'
    mission.choose('order.type.0', '')
    assert 'au choix du tirage' in mission.summary('order.main') and mission.field('order.role.0').count() == 0
    assert page.evaluate(OVERFLOW) == []


@BOTH
@pytest.mark.parametrize('aircraft, role, side, period', FLOWN)
def test_whatever_the_main_flight_is_the_others_do_the_rest(online, width, touch, aircraft, role, side, period):
    mission = online(width, 844, touch=touch).with_terrain()
    page, press = mission.page, lambda button: button.tap() if touch else button.click()
    mission.start('generate', flown=dict(type=aircraft, count=3, side=side, period=period))
    mission.choose('order.role.0', role)
    press(mission.field('order.compose.full'))
    roles = [line.split(' (')[-1].split(',')[0] for line in coming(mission)]
    wanted = {'cap': ['attaque', 'SEAD'], 'support': ['attaque', 'CAP', 'SEAD'], 'strike': ['CAP', 'SEAD']}[role]
    assert roles == wanted and all(line.startswith('2 × ') and line.endswith('IA)') for line in coming(mission))
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    generate(mission).click()
    page.wait_for_function('missionGenerator.store')
    drawn = page.evaluate('missionGenerator.store.state.meta.generator.order')
    assert (drawn['side'], drawn['period'], drawn['players']['flights'][0]) == (side, period, {'type': aircraft, 'count': 3, 'role': role})
    # the page again, another day: the mission of the last time, and an aircraft that nobody has chosen
    later = mission.another_tab(page.url)
    later.start('generate', flown=None)
    names = {'blue': 'bleu', 'red': 'rouge', 'coldWar': 'guerre froide', 'modern': 'moderne'}
    assert said(later) == f'Frappe, {names[side]}, {names[period]}, 90 min'
    assert later.field('order.type.0').input_value() == '' and coming(later) == []
    assert list(later.options('order.type.0')[later.text('order.recent')].values()) == [aircraft]


def test_a_helicopter_can_come_out_of_the_draw_for_the_red_side(online):
    mission = online().with_terrain()
    page, drawn = mission.page, set()
    mission.start('generate', flown=None)
    for name in ('genre=support', 'side=red'):
        mission.field(f'order.{name}').click()
    for seed in (f'RED-{i}' for i in range(9)):
        mission.order(seed)
        generate(mission).click()
        page.wait_for_function('seed => missionGenerator.store?.state.meta.generator.order.seed === seed', arg=seed)
        [main] = page.evaluate('missionGenerator.store.state.meta.generator.order.form.flights')
        assert main['role'] == 'support'
        drawn.add(main['type'])
        if drawn & {'Mi-24P', 'Mi-8MT'}:
            return
        open_order(mission)
        mission.choose('order.type.0', '')
    raise AssertionError(drawn)


@BOTH
def test_an_aircraft_that_attacks_nothing_is_said_and_a_touch_adds_the_attack(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    page, press = mission.page, lambda button: button.tap() if touch else button.click()
    mission.start('generate', flown=dict(type='C-130J-30', count=1, side='blue', period='modern'))
    warning = page.locator('.mg-panel').get_by_text(mission.text('order.noAttack'))
    assert warning.is_visible() and page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    press(mission.field('order.noAttack.add'))
    assert warning.count() == 0 and [line.split(' (')[-1] for line in coming(mission)] == ['attaque, IA)']


@pytest.mark.parametrize('year, known, unknown', [(1960, {'F-100D', 'F-86F'}, 'SEAD'), (2010, None, None)])
def test_the_year_of_an_open_mission_casts_the_aircraft(online, year, known, unknown):
    mission = online().with_terrain()
    mission.start('blank')
    mission.page.wait_for_function('missionGenerator.store')
    mission.ask('set_date_time', date=f'{year}-06-01')
    generate(mission).click()
    mission.fly('F-86F Sabre' if year < 1970 else 'A-10C', 2, 'blue', 'coldWar')
    mission.field('order.compose.full').click()
    models = {line.split('× ')[1].split(' (')[0] for line in coming(mission)}
    assert models and (known is None or models <= known)
    card = mission.field('order.compose.full').inner_text()
    assert ('1965' in card) == (unknown is not None) and mission.page.evaluate(OVERFLOW) == []


def test_the_tool_of_the_map_asks_for_an_aircraft_once(online):
    mission = online().with_terrain()
    page = mission.page
    mission.start('blank')
    mission.edit()
    page.locator('.mg-tool-row').get_by_role('radio', name=mission.texts['tool.flight'], exact=True).click()
    tool, first = page.locator('.mg-tool-options'), mission.text('tool.flight.choose.first')
    assert tool.get_by_text(first).is_visible()
    page.evaluate("""() => missionGenerator.session.tool.set('flight', { type: 'JF-17', count: 1 })""")
    assert tool.get_by_text(first).count() == 0 and tool.locator('[name=tool-type]').input_value() == 'JF-17'


@pytest.mark.parametrize('theme', THEMES)
def test_the_first_visit_can_be_read_in_every_theme(online, theme):
    mission = online(390, 844, touch=True)
    mission.start('generate', flown=None)
    set_theme(mission.page, theme)
    assert mission.page.evaluate(CONTRAST) == []
