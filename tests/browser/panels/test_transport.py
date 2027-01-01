"""Having men taken somewhere, and crates to sling: who takes them, where, and what is said of it."""
import pytest

from checks import OVERFLOW, SMALL_TARGETS

SIZES = [(800, 1090), (1280, 650), (390, 844)]
BLUE = {'side': 'blue', 'country': 'CJTF Blue'}
#: Free, flat ground, far enough from each other.
MEN, DROP, ELSEWHERE = {'x': 43400, 'y': 7600}, {'x': 53500, 'y': 2000}, {'x': 50000, 'y': 2500}
SPACE = str.maketrans({'\u00a0': ' ', '\u202f': ' '})


@pytest.fixture
def men(online):
    """men(width, …, count=…, flight=…): a group of infantry in hand, its panel open; `flight`: what there is to take it."""
    def start(width=1280, height=650, count=8, flight=None, **more):
        mission = online(width, height, touch=True, **more).with_terrain()
        mission.start('blank')
        given = {**BLUE, 'pos': MEN, 'units': [{'type': 'Soldier M4', 'count': count}], 'layout': 'line', 'spacingM': 8}
        mission.men = mission.ask('add_group', name='HOM-1', **given)['groupId']
        if flight is not None:
            usual = {'name': 'LIFT', 'type': 'UH-1H', 'count': 2, 'player': True, 'start': 'air', 'pos': {'x': 46000, 'y': 3000},
                     'route': [{'pos': {'x': 60400, 'y': 17600}}]}
            mission.flight = mission.ask('add_flight', **{**BLUE, **usual, **flight})['groupId']
        mission.select('group', mission.men)
        open_panel(mission)
        return mission
    return start


def open_panel(mission):
    mission.tab('mission')
    mission.unfold()


def touch_near(mission, place):
    """Touches a place that is refused: the map goes on waiting."""
    touch(mission, place, taken=False)


def touch(mission, place, taken=True):
    """Touches a place of the map, once it is in sight."""
    page = mission.page
    page.locator('.mg-pick').wait_for()
    x, y = page.evaluate("""({ x, y }) => {
      const { lat, lon } = RPMM.dcsToLl('Syria', x, y), map = RPMM.map();
      map.setView([lat, lon], 11, { animate: false });
      const at = map.latLngToContainerPoint([lat, lon]), box = map.getContainer().getBoundingClientRect();
      return [box.x + at.x, box.y + at.y];
    }""", place)
    page.touchscreen.tap(x, y)
    if taken:
        page.locator('.mg-pick').wait_for(state='detached')


def plain(mission, key):
    return mission.text(key).translate(SPACE)


def problems(mission):
    return [one['code'] for sentence in mission.ask('list_triggers')['sentences'] for one in sentence['problems']]


def text(mission, name):
    return mission.page.locator(f'.mg-panel [data-fold="{name}"]').inner_text().translate(SPACE)


@pytest.mark.parametrize('size', SIZES)
def test_players_take_the_men_in_one_touch_on_the_map(men, size):
    mission = men(*size, flight={})
    assert mission.summary('group.carry') == mission.text('carry.onFoot')
    assert [name.translate(SPACE) for name in mission.options('carry.who')[mission.text('carry.there')]] == ['LIFT, 2 × UH-1H, joueurs']
    assert mission.field('carry.who').input_value() == str(mission.flight)
    assert '8 hommes, soit 800 kg dans un appareil.' in text(mission, 'group.carry')

    def take():
        mission.field('carry.pick').click()
        touch(mission, DROP)
    mission.step_in('mission', take, 'op.carry')
    [sentence] = mission.ask('list_triggers')['sentences']
    values = sentence['values']
    assert (sentence['recipe'], values['flightId'], values['troops']) == ('troopsCarried', mission.flight, [mission.men])
    assert abs(values['to']['x'] - DROP['x']) < 200 and abs(values['to']['y'] - DROP['y']) < 200
    [arrival] = sentence['groupIds']
    assert mission.group(arrival)['lateActivation'] and len(mission.group(arrival)['units']) == 8
    mission.unfold()
    said = text(mission, 'group.carry')
    assert 'LIFT emmène HOM-1 à 12 km.' in said and plain(mission, 'carry.unseen') in said
    assert mission.page.evaluate(OVERFLOW) == [] and mission.page.evaluate(SMALL_TARGETS) == []

    mission.select('group', mission.flight)
    assert mission.summary('flight.carry') == 'emmène HOM-1'
    mission.select('group', arrival)
    mission.unfold()
    assert plain(mission, 'carry.arrival') in mission.page.locator('.mg-panel').inner_text().translate(SPACE)
    assert mission.field('carry.who').count() == 0

    mission.select('group', mission.men)
    mission.step_in('mission', lambda: mission.field('carry.leave').click(), 'op.leave')
    assert mission.ask('list_triggers')['sentences'] == []
    assert arrival not in [item['id'] for item in mission.ask('list_objects', kind='group')['items']]


@pytest.mark.parametrize('size', SIZES)
def test_a_second_group_goes_with_the_first_one_or_elsewhere(men, size):
    mission = men(*size, flight={})
    mission.ask('set_payload', groupId=mission.flight, pylons={}, fuelShare=0.7)
    mission.ask('carry_troops', groupIds=[mission.men], flightId=mission.flight, to=DROP, language='fr')
    squad = {'units': [{'type': 'Soldier M4', 'count': 8}], 'layout': 'line', 'spacingM': 8}
    second, third = [mission.ask('add_group', name=f'HOM-{i}', **BLUE, pos={'x': MEN['x'] + 30, 'y': MEN['y'] + 70 * i}, **squad)['groupId']
                     for i in (2, 3)]
    mission.select('group', second)
    open_panel(mission)
    assert 'LIFT emmène HOM-1 à 1' in text(mission, 'group.carry')
    mission.step_in('mission', lambda: mission.field('carry.withOthers').click(), 'op.carry')
    [sentence] = mission.ask('list_triggers')['sentences']
    assert sentence['values']['troops'] == [mission.men, second] and sentence['problems'] == []
    mission.unfold()
    assert 'LIFT emmène HOM-1 et HOM-2 à 1' in text(mission, 'group.carry')

    mission.select('group', third)
    open_panel(mission)
    assert mission.page.evaluate(OVERFLOW) == [] and mission.page.evaluate(SMALL_TARGETS) == []
    mission.field('carry.pick').click()
    touch(mission, ELSEWHERE)
    one, other = mission.ask('list_triggers')['sentences']
    assert (one['values']['troops'], other['values']['troops']) == ([mission.men, second], [third])
    assert (other['values']['toMark'], one['values']['text']) == ('Dépose 2', 'Dépose : les troupes sont à terre.')
    mission.select('group', mission.flight)
    assert mission.summary('flight.carry') == 'emmène HOM-1, HOM-2 et HOM-3'


def test_too_many_men_are_split_and_what_must_come_off_is_one_touch_away(men):
    mission = men(count=20, flight={'count': 1})
    mission.ask('set_payload', groupId=mission.flight, pylons={})
    mission.unfold()
    assert '20 hommes : le groupe sera partagé en 3, 700 kg par appareil.' in text(mission, 'group.carry')
    mission.fill('carry.menEach', 10)
    assert 'partagé en 2, 1 000 kg par appareil.' in text(mission, 'group.carry')
    mission.field('carry.pick').click()
    touch(mission, DROP)
    [sentence] = mission.ask('list_triggers')['sentences']
    assert [len(mission.group(id)['units']) for id in sentence['values']['troops']] == [10, 10]
    mission.unfold()
    assert '2 groupes pour un seul appareil' in text(mission, 'group.carry') and 'TOO_HEAVY_WITH_MEN' in problems(mission)
    fix = mission.field(f"trigger.{sentence['id']}.TOO_HEAVY_WITH_MEN")
    assert fix.inner_text().translate(SPACE).startswith('Partir avec ')
    fix.click()
    assert 'TOO_HEAVY_WITH_MEN' not in problems(mission)


def test_a_flight_of_the_ai_gets_its_orders_and_says_what_its_cabin_takes(men):
    mission = men(flight={'player': False, 'type': 'Mi-8MT', 'count': 1})
    assert 'DCS y fait monter 24 hommes au plus.' in text(mission, 'group.carry')
    mission.field('carry.pick').click()
    touch(mission, DROP)
    assert mission.ask('list_triggers')['sentences'] == []
    names = [point['name'] for point in mission.group(mission.flight)['route']]
    assert names[-2:] == ['PRISE', 'DÉPOSE']
    mission.unfold()
    assert 'LIFT emmène HOM-1 à 12 km.' in text(mission, 'group.carry')
    assert plain(mission, 'carry.byAi') in text(mission, 'group.carry')
    mission.step_in('mission', lambda: mission.field('carry.leave').click(), 'op.leave')
    assert len(mission.group(mission.flight)['route']) == len(names) - 2


@pytest.mark.parametrize('size', SIZES)
def test_a_helicopter_without_a_cabin_is_greyed_and_says_why(men, size):
    mission = men(*size, flight={'player': False, 'type': 'Ka-50', 'count': 1})
    who = mission.field('carry.who')
    shut = who.locator('option', has_text='LIFT')
    assert shut.is_disabled() and 'pas de soute pour des hommes' in shut.text_content().translate(SPACE)
    assert who.input_value() == 'new players'
    mission.choose('carry.who', 'new ai')
    types = mission.field('carry.type')
    assert types.locator('option[value="Ka-50"]').is_disabled() and types.locator('option[value="Mi-8MT"]').is_enabled()
    assert mission.text('carry.type.noCabin') in mission.options('carry.type')
    mission.choose('carry.type', 'SH-60B')
    assert mission.field('carry.menEach').input_value() == '4'
    assert '8 hommes : le groupe sera partagé en 2, 400 kg par appareil.' in text(mission, 'group.carry')
    assert mission.page.evaluate(OVERFLOW) == [] and mission.page.evaluate(SMALL_TARGETS) == []

    mission.select('group', mission.flight)
    open_panel(mission)
    offered = [value for group in mission.options('tasks.add').values() for value in group.values()]
    assert offered and not any('pickUp' in value or 'dropOff' in value for value in offered)
    assert 'Ni « Embarquer », ni « Débarquer »' in text(mission, 'group.tasks')
    assert mission.page.evaluate(OVERFLOW) == []


def test_a_new_flight_of_players_waits_beside_the_men(men):
    mission = men()
    assert mission.field('carry.who').input_value() == 'new players'
    assert mission.field('carry.type').input_value()
    mission.choose('carry.type', 'UH-1H')
    mission.field('carry.pick').click()
    touch(mission, DROP)
    [sentence] = mission.ask('list_triggers')['sentences']
    flight = mission.group(sentence['values']['flightId'])
    assert flight['players'] == 1 and flight['units'][0]['type'] == 'UH-1H'
    assert abs(flight['x'] - MEN['x']) + abs(flight['y'] - MEN['y']) < 400
    assert 'PARKED_IN_PICKUP' in problems(mission)


def test_a_tank_waits_for_nobody(online):
    mission = online(1280, 650).with_terrain()
    mission.start('blank')
    mission.select('group', mission.ask('add_group', **BLUE, pos=MEN, units=[{'type': 'M-60'}])['groupId'])
    open_panel(mission)
    assert mission.page.locator('[data-fold="group.carry"]').count() == 0
    offered = [value for group in mission.options('tasks.add').values() for value in group.values()]
    assert offered and not any('waitForTransport' in value for value in offered)


@pytest.mark.parametrize('size', SIZES)
def test_the_sentence_reads_and_changes_in_its_tab(men, size):
    mission = men(*size, flight={})
    page = mission.page
    mission.field('carry.pick').click()
    touch(mission, DROP)
    mission.unfold()
    mission.field('carry.open').click()
    said = page.locator('.mg-said .mg-phrase').inner_text().translate(SPACE)
    assert said.startswith('LIFT emmène HOM-1 jusqu’à ') and 'Une fois tous les groupes à terre, afficher' in said
    mission.unfold()
    change = lambda name, value: mission.step_in('triggers', lambda: mission.fill(name, value), 'op.trigger')
    change('trigger.manKg', 90)
    change('trigger.boarding', 'On monte : {s} s.')
    [sentence] = mission.ask('list_triggers')['sentences']
    assert (sentence['values']['manKg'], sentence['values']['boarding']) == (90, 'On monte : {s} s.')
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    page.locator('.mg-said .mg-blank[name$=".to"]').click()
    mission.field('trigger.to.pick').click()
    touch(mission, ELSEWHERE)
    [moved] = mission.ask('list_triggers')['sentences']
    assert abs(moved['values']['to']['x'] - ELSEWHERE['x']) < 200 and moved['problems'] == sentence['problems']


@pytest.mark.parametrize('size', SIZES)
def test_a_crate_has_a_mass_a_place_and_helicopters_that_can_lift_it_or_not(online, size):
    mission = online(*size, touch=True).with_terrain()
    mission.start('blank')
    flights = [('FORT', 'Mi-8MT', 'CJTF Blue'), ('LEGER', 'SA342L', 'CJTF Blue'), ('MYSTERE', 'CH-53E', 'CJTF Blue'),
               ('SANS', 'Mi-24V', 'CJTF Blue')]
    for i, (name, type, country) in enumerate(flights):
        mission.ask('add_flight', side='blue', country=country, name=name, type=type, count=1, player=False, start='air',
                    pos={'x': 46000, 'y': 3000 + 500 * i}, route=[{'pos': {'x': 60400, 'y': 17600}}])
    crate = mission.ask('add_static', **BLUE, type='ammo_cargo', pos=MEN)['groupId']
    mission.select('group', crate)
    open_panel(mission)
    said = text(mission, 'group.crate')
    assert mission.field('crate.mass').input_value() == '1500'
    assert 'c’est notre choix' not in said
    assert 'FORT (Mi-8MTV2) : oui' in said and 'LEGER (SA342L) : trop lourde, il ne peut plus prendre que ' in said
    assert 'nous ne connaissons pas ses masses.' in said and 'Nous ne savons pas s’il a un crochet' not in said
    assert 'SANS (Mi-24V) : non, DCS ne lui donne pas de crochet.' in said
    # the DCS editor has this one between 1,000 and 2,000 kg
    mission.step_in('mission', lambda: mission.fill('crate.mass', 2100) or mission.fill('crate.mass', 1200), 'op.mass')
    assert mission.group(crate)['units'][0]['look']['mass'] == 1200

    mission.field('crate.deliver').click()
    touch_near(mission, MEN)
    assert 'DCS la compterait pour livrée dès le départ' in mission.page.locator('.mg-pick').inner_text().translate(SPACE)
    assert mission.ask('list_triggers')['sentences'] == []
    mission.page.keyboard.press('Escape')
    mission.page.locator('.mg-pick').wait_for(state='detached')

    def deliver():
        mission.field('crate.deliver').click()
        touch(mission, DROP)
    mission.step_in('mission', deliver, 'op.addTrigger')
    [sentence] = mission.ask('list_triggers')['sentences']
    assert (sentence['recipe'], sentence['values']['loadId'], sentence['problems']) == ('loadDelivered', crate, [])
    mission.unfold()
    said = text(mission, 'group.crate')
    assert 'Quand la charge Caisses de munitions est décrochée à moins de 100 m de ' in said and plain(mission, 'crate.unseen') in said
    assert mission.field('crate.deliver').inner_text() == mission.text('crate.elsewhere')

    def elsewhere():
        mission.field('crate.deliver').click()
        touch(mission, ELSEWHERE)
    mission.step_in('mission', elsewhere, 'op.trigger')
    [changed] = mission.ask('list_triggers')['sentences']
    assert changed['id'] == sentence['id'] and abs(changed['values']['to']['x'] - ELSEWHERE['x']) < 200
    assert mission.page.evaluate(OVERFLOW) == [] and mission.page.evaluate(SMALL_TARGETS) == []


def test_the_briefing_tells_the_transport_and_the_route_is_offered(men):
    mission = men(800, 1090)
    flight = {'type': 'UH-1H', 'count': 1, 'player': True}
    flown = mission.ask('carry_troops', groupIds=[mission.men], flight=flight, to=DROP, language='fr')['flightId']
    mission.ask('set_group', groupId=flown, name='LIFT')
    mission.tab('briefing')
    said = mission.page.locator('.mg-briefing').inner_text().translate(SPACE)
    assert '8 fantassins attendent un hélicoptère' in said and 'LIFT : emmener 8 fantassins jusqu’à la dépose' in said
    assert 'attendez 20 s' in said and 'vers la prise' not in said and 'à côté de la prise' in said
    assert 'Aucun objectif' not in said and 'La mission ne désigne' not in said and 'reste à tracer' not in said
    mission.unfold()
    assert 'MG_1_DELIVERED' in mission.page.locator('.mg-sheet').input_value()

    mission.tab('mission')
    mission.select_nothing()
    assert mission.text('list.toCarry.one', n=1) in mission.page.locator('.mg-panel .mg-heading').inner_text()
    facts = mission.page.locator('.mg-panel .mg-facts').inner_text()
    assert '8' in facts.split() and '16' not in facts.split()
    listed = mission.page.locator('.mg-panel .mg-list').inner_text()
    assert 'HOM-1, à la dépose' in listed and '-ARR' not in listed

    mission.select('group', flown)
    mission.unfold()
    mission.step_in('mission', lambda: mission.field('carry.route').click(), 'op.carryRoute')
    assert [point['name'] for point in mission.group(flown)['route'][1:]] == ['PRISE', 'DÉPOSE']
    mission.unfold()
    assert mission.field('carry.route').count() == 0


def test_a_flight_with_its_usual_weapons_leaves_without_them_in_one_touch_beside_the_check(men):
    mission = men(flight={'count': 1})
    mission.ask('carry_troops', groupIds=[mission.men], flightId=mission.flight, to=DROP, language='fr')
    assert 'TOO_HEAVY_WITH_MEN' in problems(mission)
    mission.select_nothing()
    mission.unfold()
    fix = mission.field('check.fix.TOO_HEAVY_WITH_MEN')
    assert fix.inner_text().startswith('Partir sans armes, avec ')
    mission.step_in('mission', fix.click, 'op.load')
    assert 'TOO_HEAVY_WITH_MEN' not in problems(mission)


def test_a_drop_off_in_the_water_is_refused_and_the_closest_place_is_offered(men):
    mission = men(800, 1090, flight={})
    lake = {'x': 40400, 'y': 2400}
    mission.field('carry.pick').click()
    page = mission.page
    page.locator('.mg-pick').wait_for()
    x, y = page.evaluate("""({ x, y }) => {
      const { lat, lon } = RPMM.dcsToLl('Syria', x, y), map = RPMM.map();
      map.setView([lat, lon], 13, { animate: false });
      const at = map.latLngToContainerPoint([lat, lon]), box = map.getContainer().getBoundingClientRect();
      return [box.x + at.x, box.y + at.y];
    }""", lake)
    page.touchscreen.tap(x, y)
    rather = page.locator('.mg-pick [name="pick.rather"]')
    rather.wait_for()
    assert 'La place la plus proche' in page.locator('.mg-pick').inner_text() and mission.ask('list_triggers')['sentences'] == []
    mission.step(rather.click, 'op.carry')
    [sentence] = mission.ask('list_triggers')['sentences']
    to = sentence['values']['to']
    assert 20 < ((to['x'] - lake['x']) ** 2 + (to['y'] - lake['y']) ** 2) ** .5 < 3000


@pytest.mark.parametrize('size', SIZES)
def test_the_tool_of_the_buildings_puts_a_crate_of_the_mass_that_one_wants(online, size):
    mission = online(*size, touch=True).with_terrain()
    mission.start('blank')
    page = mission.page
    mission.edit()
    page.evaluate("missionGenerator.session.tool.set('building', { type: 'uh1h_cargo', side: 'blue' })")
    field = page.locator('[name="crate.mass"]:visible')
    assert field.input_value() == '700'
    field.fill('1200')
    field.press('Tab')
    page.wait_for_function("missionGenerator.session.tool.get().options.mass?.kg === 1200")
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    page.evaluate("missionGenerator.session.tool.set('building', { type: 'barrels_cargo' })")
    # the bar is written again once the hand has left the field, one turn of the page later: the mass is the usual one of this crate then
    page.wait_for_function("""[...document.querySelectorAll('[name="crate.mass"]')]
      .filter(one => one.checkVisibility()).map(one => one.value).join() === '480'""")
    page.evaluate("missionGenerator.session.tool.set('building', { type: '.Command Center' })")
    assert page.locator('[name="crate.mass"]:visible').count() == 0
