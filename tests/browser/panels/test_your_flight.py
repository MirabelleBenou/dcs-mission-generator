"""« Ton vol »: the page supposes neither an aircraft, nor a side, nor a period; it asks once, and remembers."""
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


@BOTH
def test_the_first_time_nothing_is_chosen_and_the_button_says_what_is_missing(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    page, press = mission.page, lambda button: button.tap() if touch else button.click()
    mission.start('generate', flown=None)
    chosen = page.locator('.mg-panel :is([name^="order.side"], [name^="order.period"])[aria-checked=true]')
    assert mission.field('order.type.0').input_value() == '' and chosen.count() == 0
    sets = [mission.field(f'order.compose.{name}') for name in ('alone', 'supported', 'full')]
    assert all(card.is_disabled() for card in sets)
    everything = [mission.text(f'order.lack.{name}') for name in ('type', 'side', 'period')]
    first = mission.text('order.choose.first', list=f'{everything[0]}, {everything[1]} et {everything[2]}')
    assert page.locator('.mg-presets').get_by_text(first).is_visible()
    said = lambda: generate(mission).inner_text()
    ask = lambda name: mission.text('order.choose', what=mission.text(f'order.lack.{name}'))
    assert said() == ask('type')
    press(generate(mission))                                          # a touch leads to the field, and draws nothing
    page.wait_for_function('document.activeElement.textContent.startsWith("Choisis ton appareil")')
    assert page.evaluate('missionGenerator.store') is None
    mission.choose('order.type.0', 'F-16C_50')
    assert said() == ask('side')
    press(mission.field('order.side=red'))
    assert said() == ask('period')
    press(mission.field('order.period=modern'))
    assert said() == mission.text('order.generate') and not any(card.is_disabled() for card in sets)
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []


@BOTH
@pytest.mark.parametrize('aircraft, role, side, period', FLOWN)
def test_whatever_one_flies_the_others_do_the_rest_and_it_comes_back(online, width, touch, aircraft, role, side, period):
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
    # the page again, another day
    later = mission.another_tab(page.url)
    later.start('generate', flown=None)
    assert [later.field(f'order.{name}.0').input_value() for name in ('type', 'count', 'role')] == [aircraft, '3', role]
    assert later.field(f'order.side={side}').get_attribute('aria-checked') == 'true' and coming(later) == []
    assert generate(later).inner_text() == later.text('order.generate')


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


def test_the_tool_of_the_map_asks_once_too_and_the_order_starts_from_it(online):
    mission = online().with_terrain()
    page = mission.page
    mission.start('blank')
    mission.edit()
    page.locator('.mg-tool-row').get_by_role('radio', name=mission.texts['tool.flight'], exact=True).click()
    tool = page.locator('.mg-tool-options')
    first = mission.text('order.choose.first', list=f"{mission.text('order.lack.side')} et {mission.text('order.lack.type')}")
    assert tool.get_by_text(first).is_visible()
    page.evaluate("""() => missionGenerator.session.tool.set('flight', { side: 'red', type: 'JF-17', count: 1 })""")
    assert tool.get_by_text(first).count() == 0


@pytest.mark.parametrize('theme', THEMES)
def test_the_first_visit_can_be_read_in_every_theme(online, theme):
    mission = online(390, 844, touch=True)
    mission.start('generate', flown=None)
    set_theme(mission.page, theme)
    assert mission.page.evaluate(CONTRAST) == []
