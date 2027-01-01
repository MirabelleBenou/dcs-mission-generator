"""« Vols des joueurs »: whoever makes the mission has nothing to choose, and the device remembers the mission, never the aircraft."""
import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme

BOTH = pytest.mark.parametrize('width, touch', [(390, True), (1440, False)])
FLOWN = [('F-14B', 'cap', 'blue', 'modern'), ('SA342M', 'support', 'blue', 'coldWar'), ('AJS37', 'strike', 'red', 'modern')]


def generate(mission):
    return mission.page.locator('[name=generate]:visible')


def coming(mission):
    """In what the AI comes, for the flights of players and then for nobody in particular."""
    lines = [*mission.page.locator('.mg-support .mg-section-title').all_inner_texts(),
             *mission.page.locator('.mg-panel [data-fold^="order.other."] > .ui-fa-box .ui-sum').all_inner_texts()]
    return [line.replace('\u00a0', ' ') for line in lines]


def asked(mission):
    """What the order of the last draw says of each flight."""
    return mission.page.evaluate('missionGenerator.store.state.meta.generator.order.players.flights')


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
    order = [f'order.{name}' for name in ('mission', 'players', 'others', 'objective', 'enemy', 'seed')]
    assert [name for name in folds if name in order] == order
    assert said(mission) == 'Frappe, bleu, guerre froide, 90 min' and mission.field('order.type.0').input_value() == ''
    assert mission.summary('order.players').replace('\u00a0', ' ') == '2 × au choix du tirage, attaque, sans soutien'
    boxes = [mission.field(f'order.support.0.{role}') for role in ('cap', 'sead', 'escort')]
    assert not any(box.is_checked() or box.is_disabled() for box in boxes)
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    press(boxes[0])
    press(boxes[1])
    assert len(coming(mission)) == 2 and all(line.endswith(', au choix du tirage') for line in coming(mission))
    mission.order('FIRST-1')
    assert generate(mission).inner_text() == mission.text('order.generate')
    press(generate(mission))
    page.wait_for_function('missionGenerator.store')
    [first, *others] = asked(mission)
    assert first['role'] == 'strike' and 'crew' not in first
    assert [(one['role'], one['crew'], one['for']) for one in others] == [('cap', 'ai', 0), ('sead', 'ai', 0)]
    # its card says what was drawn, and it can go back to the draw
    drawn = page.evaluate('missionGenerator.store.state.meta.generator.order.form.flights[0]')
    open_order(mission)
    assert mission.field('order.type.0').input_value() == drawn['type'] and drawn['cast']
    assert boxes[0].is_checked() and boxes[1].is_checked()
    mission.choose('order.type.0', '')
    assert 'au choix du tirage' in mission.summary('order.players') and mission.field('order.role.0').input_value() == ''
    assert page.evaluate(OVERFLOW) == []


@BOTH
@pytest.mark.parametrize('aircraft, role, side, period', FLOWN)
def test_whatever_the_players_fly_the_ai_does_what_makes_sense_for_it(online, width, touch, aircraft, role, side, period):
    mission = online(width, 844, touch=touch).with_terrain()
    page, press = mission.page, lambda button: button.tap() if touch else button.click()
    mission.start('generate', flown=dict(type=aircraft, count=3, side=side, period=period))
    mission.choose('order.role.0', role)
    wanted = {'cap': ['sead'], 'support': ['cap', 'sead'], 'strike': ['cap', 'sead', 'escort']}[role]
    names = page.locator('.mg-panel [name^="order.support.0."]').evaluate_all('list => list.map(({ name }) => name)')
    assert names == [f'order.support.0.{one}' for one in wanted]
    for name in names:
        press(mission.field(name))
    assert len(coming(mission)) == len(wanted) and all(line.startswith('2 × ') for line in coming(mission))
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
        [flight] = asked(mission)
        assert flight['role'] == 'support'
        drawn.add(flight['type'])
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
    assert warning.count() == 0 and mission.summary('order.others').endswith(', attaque')


@pytest.mark.parametrize('year, known, lacks', [(1960, {'F-100D', 'F-86F'}, True), (2010, None, False)])
def test_the_year_of_an_open_mission_casts_the_aircraft(online, year, known, lacks):
    mission = online().with_terrain()
    mission.start('blank')
    mission.page.wait_for_function('missionGenerator.store')
    mission.ask('set_date_time', date=f'{year}-06-01')
    generate(mission).click()
    mission.fly('F-86F Sabre' if year < 1970 else 'A-10C', 2, 'blue', 'coldWar')
    for role in ('cap', 'escort'):
        mission.field(f'order.support.0.{role}').click()
    models = {line.split('× ')[1].split(',')[0] for line in coming(mission)}
    assert models and (known is None or models <= known)
    box = mission.field('order.support.0.sead')
    why = mission.page.get_by_text(mission.text('order.supports.missing.blue', year=1965))
    assert box.is_disabled() == lacks == (why.count() == 1) and mission.page.evaluate(OVERFLOW) == []


@BOTH
def test_a_mission_of_1944_is_told_where_the_generator_starts_and_moves_there_at_a_touch(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    page, press = mission.page, lambda button: button.tap() if touch else button.click()
    mission.start('blank')
    page.wait_for_function('missionGenerator.store')
    mission.ask('set_date_time', date='1944-06-06')
    if touch:
        mission.tab('mission')
    press(generate(mission))
    told = page.get_by_text(mission.text('order.tooEarly', year=1944))
    assert told.is_visible() and page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    press(mission.field('order.tooEarly'))
    told.wait_for(state='detached')
    assert mission.field('order.date').input_value() == '1961-06-06'
    mission.tab('settings')
    mission.unfold()
    assert mission.field('settings.date').input_value() == '1961-06-06'


@BOTH
def test_two_f100_that_attack_with_a_cover_take_four_touches(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    page, press = mission.page, lambda button: button.tap() if touch else button.click()
    mission.start('generate', flown=None)
    mission.choose('order.type.0', 'F-100D')
    press(mission.field('order.support.0.cap'))
    assert mission.summary('order.players').replace('\u00a0', ' ') == '2 × F-100D, attaque, avec couverture'
    press(generate(mission))
    page.wait_for_function('missionGenerator.store')
    [attack, cover] = asked(mission)
    assert (attack['type'], attack['role'], cover['role'], cover['for'], cover['crew']) == ('F-100D', 'strike', 'cap', 0, 'ai')
    if touch:
        mission.tab('mission')
    names = [flight['name'] for flight in page.evaluate('missionGenerator.store.state.meta.generator.summary.package.flights')]
    under = page.locator('.mg-time-line.mg-serves')
    assert under.count() == 1 and mission.text('serves.cap', name=names[0]) in under.inner_text()
    assert not page.get_by_text('principal').count()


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
