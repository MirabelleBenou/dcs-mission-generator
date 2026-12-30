"""What a flight carries, wears and hears, and where it starts: each choice is one operation and one step of undo."""
import re

import pytest

ROUTE = [{'pos': {'x': 40400, 'y': 7600}}, {'pos': {'x': 60400, 'y': 17600}}]


def put_flight(mission, **more):
    """Two Mi-24P of players on the parking of the closest airfield."""
    given = {'side': 'blue', 'country': 'CJTF Blue', 'type': 'Mi-24P', 'count': 2, 'player': True, 'start': 'parkingCold', 'route': ROUTE,
             **more}
    if given['start'].startswith('parking'):
        given['airbaseId'] = mission.base
    return mission.ask('add_flight', **given)['groupId']


@pytest.fixture
def new_flight(online):
    """new_flight(type=…, count=…, player=…): the page with this flight chosen, everything folded."""
    def start(width=1440, height=900, language='fr', touch=False, **more):
        mission = online(width, height, language, touch).with_terrain()
        mission.start('blank')
        mission.base = mission.ask('list_airbases', near=ROUTE[0]['pos'], text='Rayak', limit=1)['airbases'][0]['id']
        mission.id = put_flight(mission, **more)
        mission.select('group', mission.id)
        mission.tab('mission')
        return mission
    return start


def payloads(mission):
    return [{key: value for key, value in load.items() if key != 'unitId'} for load in
            mission.ask('get_object', ref={'kind': 'group', 'id': mission.id}, parts=['payload'])['object']['payload']]


def numbered(table):
    """A Lua table comes as a list when its numbers follow each other from 1."""
    return {str(i): value for i, value in enumerate(table, 1)} if isinstance(table, list) else table


def weapons(mission):
    return [{station: weapon['CLSID'] for station, weapon in numbered(load['pylons']).items()} for load in payloads(mission)]


def scale(mission):
    return mission.page.locator('.mg-mass p').inner_text()


def test_a_ready_loadout_comes_first_and_the_summary_says_it(new_flight):
    mission = new_flight()
    ready = {item['id']: item for item in mission.ask('list_equipment', type='Mi-24P', what='payloads')['items']}
    assert ready['strike-1984']['name']['fr'] in mission.summary('group.load') and '85' in mission.summary('group.load')
    mission.fold('group.load')
    assert mission.field('load.strike-1984').get_attribute('aria-pressed') == 'true'
    mission.step(lambda: mission.field('load.strike-1976').click(), 'op.load')
    assert weapons(mission) == [ready['strike-1976']['pylons']] * 2
    assert ready['strike-1976']['name']['fr'] in mission.summary('group.load') and '95' in mission.summary('group.load')
    # what came into service later is not in the way, and can still be chosen
    assert mission.field('load.strike-1996').count() == 0
    mission.fold('group.load.others')
    mission.step(lambda: mission.field('load.none').click(), 'op.load')
    assert weapons(mission) == [{}, {}] and mission.text('flight.unarmed') in mission.summary('group.load')


@pytest.mark.parametrize('type, station', [('Mi-24P', '7'), ('Mi-24P', '3'), ('F-16C_50', '4'), ('FA-18C_hornet', '5')])
def test_a_pylon_offers_what_the_core_takes_and_nothing_else(new_flight, type, station):
    mission = new_flight(type=type, count=1)
    mission.fold('group.load')
    mission.fold('group.load.pylons')
    offered = {value for texts in mission.options(f'pylon.{station}').values() for value in texts.values() if value}
    known = {item['station']: item['weapons'] for item in mission.ask('list_equipment', type=type, what='weapons')['items']}[station]
    [now] = weapons(mission)
    taken = mission.page.evaluate("""([groupId, now, station, known]) => known.filter(clsid => {
      const before = missionGenerator.store.state, input = { groupId, pylons: { ...now, [station]: clsid }, evenIfTooHeavy: true };
      const { ok } = missionGenerator.store.run('set_payload', input);
      if (missionGenerator.store.state !== before) missionGenerator.store.undo();
      return ok;
    })""", [mission.id, now, station, known])
    assert offered and offered == set(taken)
    if len(offered) < len(known):
        assert str(len(known) - len(offered)) in mission.page.locator('.mg-pylon', has=mission.field(f'pylon.{station}')).inner_text()


def test_the_mass_follows_the_hand_and_what_is_too_heavy_has_two_ways_out(new_flight):
    mission = new_flight()
    mission.fold('group.load')
    slider, before = mission.field('load.fuel'), scale(mission)
    mission.page.evaluate('void (window.before = missionGenerator.store.state)')
    slider.evaluate("slider => { slider.value = 100; slider.dispatchEvent(new Event('input', { bubbles: true })); }")
    assert scale(mission) != before and mission.page.evaluate('missionGenerator.store.state === before')     # nothing is given yet
    slider.evaluate("slider => slider.dispatchEvent(new Event('change', { bubbles: true }))")
    assert mission.page.evaluate('missionGenerator.store.state === before')
    assert 'Trop lourd' in mission.page.locator('.mg-refusal:visible').inner_text()
    mission.step(lambda: mission.field('load.lessFuel').click(), 'op.load')
    assert mission.page.locator('.mg-too-heavy').count() == 0
    slider = mission.field('load.fuel')
    slider.evaluate("slider => { slider.value = 100; slider.dispatchEvent(new Event('change', { bubbles: true })); }")
    mission.step(lambda: mission.field('load.anyway').click(), 'op.load')
    assert mission.page.locator('.mg-too-heavy').count() == 1 and mission.text('load.heavy.short') in mission.summary('group.load')


def test_the_loadout_of_a_role_goes_to_the_next_line_on_a_phone(new_flight):
    mission = new_flight(390, 844, touch=True, type='F-4E-45MC', role='cap')
    mission.choose('flight.task', 'CAS')
    offer = mission.field('flight.loadForRole')
    assert 'AGM-65' in offer.inner_text() and offer.evaluate('button => button.scrollWidth <= button.clientWidth')


def test_another_role_offers_its_loadout_and_does_not_impose_it(new_flight):
    mission = new_flight(type='Mirage-F1CE', role='strike')
    bombs, offer = weapons(mission), mission.field('flight.loadForRole')
    assert offer.count() == 0
    mission.step(lambda: mission.choose('flight.task', 'Escort'), 'op.role')
    assert weapons(mission) == bombs and 'S530F' in offer.inner_text()
    mission.step(lambda: offer.click(), 'op.load')
    assert weapons(mission) != bombs and 'S530F' in mission.summary('group.load') and offer.count() == 0
    # one station changed by hand: the words stay short, and nothing more is offered
    mission.fold('group.load')
    mission.unfold()
    station = next(iter(weapons(mission)[0]))
    mission.step(lambda: mission.choose(f'pylon.{station}', ''), 'op.load')
    mission.choose('flight.task', 'CAS')
    assert offer.count() == 0
    said = mission.summary('group.load')
    assert 'S530F' in said and 'Magic 1' in said and ' - ' not in said and '(' not in said


def test_one_aircraft_is_armed_alone_and_gives_what_it_has_to_the_flight(new_flight):
    mission = new_flight(count=3)
    ids = [unit['id'] for unit in mission.group(mission.id)['units']]
    mission.fold('group.load')
    mission.field(f'load.for={ids[1]}').click()
    mission.fold('group.load.pylons')
    mission.step(lambda: mission.choose('pylon.2', ''), 'op.load')
    first, second, third = weapons(mission)
    assert '2' in first and '2' not in second and '2' in third
    assert mission.text('load.different', n=2) in mission.summary('group.load')
    mission.step(lambda: mission.field('load.copy').click(), 'op.copyEquipment')
    assert weapons(mission) == [second] * 3
    # the other wing takes the same in one touch
    mission.choose('pylon.1', '{2x9M120_Ataka_V}')
    mission.field('pylon.1.twin').click()
    assert weapons(mission)[1]['6'] == '{2x9M120_Ataka_V}'
    # and all that it has: its livery, its channels, its settings
    mission.ask('set_unit', unitId=ids[1], livery='')
    mission.ask('set_radio', unitIds=[ids[1]], radio=1, channels=[{'channel': 3, 'mhz': 140, 'modulation': 'AM', 'name': 'Tour'}])
    mission.ask('set_aircraft_options', unitIds=[ids[1]], options={'ExhaustScreen': False})
    mission.step(lambda: mission.field('equipment.copy').click(), 'op.copyEquipment')
    raw = mission.ask('get_object', ref={'kind': 'group', 'id': mission.id}, parts=['raw'])['object']['raw']['units']
    same = [[unit.get(key) for key in ('livery_id', 'Radio', 'AddPropAircraft', 'payload')] for unit in raw]
    assert same[0] == same[1] == same[2] and raw[2]['Radio'][0]['channels'][2] == 140
    mission.fold('group.radio')
    mission.field('radio.copy').click()                                                      # nothing is left to give: it says so
    mission.page.locator('#toast.show', has_text=mission.text('equipment.copy.already')).wait_for()


def test_the_livery_of_the_country_first_and_that_of_the_squadron_by_its_folder(new_flight):
    mission = new_flight(side='red', country='Russia')
    mission.fold('group.livery')
    known = mission.ask('list_equipment', type='Mi-24P', what='liveries', country='Russia')['items']
    his = [item['name'] for item in known if 'Russia' in item['countries']]
    groups = mission.options('livery')
    assert list(groups[mission.text('livery.of', country='Russia')]) == his and len(groups) == 3
    mission.step(lambda: mission.choose('livery', known[1]['id']), 'op.livery')
    assert {unit['livery'] for unit in mission.group(mission.id)['units']} == {known[1]['id']}
    assert mission.summary('group.livery') == known[1]['name']
    mission.step(lambda: mission.fill('livery.folder', 'Mes couleurs'), 'op.livery')
    assert 'mes couleurs' in mission.page.locator('#toast').inner_text().lower()          # DCS does not have it: said, not refused
    assert mission.summary('group.livery') == 'Mes couleurs'


def test_am_or_fm_is_offered_where_dcs_offers_it(new_flight):
    mission = new_flight()
    mission.page.evaluate("""() => { const { store, session } = missionGenerator, at = { x: 40400, y: 7600 };
      const { groupId } = store.run('add_flight', { side: 'blue', country: 'CJTF Blue', type: 'FA-18C_hornet', count: 1, player: true,
        start: 'air', pos: at, route: [{ pos: { x: 60400, y: 7600 } }] });
      session.selection.set({ kind: 'group', id: groupId }); }""")
    mission.fold('group.radio')
    mission.fold('group.radio.1')
    button, seen = mission.field('radio.1.1.modulation'), mission.page.locator('[data-fold="group.radio.1"] .mg-heard')
    assert button.inner_text() == 'AM' and seen.count() == 0
    mission.step(button.click, 'op.radio')
    assert button.inner_text() == 'FM'
    mission.step(lambda: mission.fill('radio.1.1.mhz', '125'), 'op.radio')
    assert button.count() == 0 and seen.first.inner_text() == 'AM'


def test_the_channels_of_the_players_and_the_frequency_of_the_flight(new_flight):
    mission = new_flight()
    mission.fold('group.radio')
    mission.step(lambda: mission.fill('radio.flight', '127,5'), 'op.frequency')
    assert mission.group(mission.id)['frequencyMhz'] == 127.5 and '127,5' in mission.summary('group.radio')
    mission.fold('group.radio.2')
    mission.step(lambda: mission.fill('radio.2.1.mhz', '40,5'), 'op.radio')
    mission.step(lambda: mission.fill('radio.2.1.name', 'Sol'), 'op.radio')
    # the R-828 is in FM, and the R-863 in AM: DCS offers no choice, so the word is there without a button
    assert mission.field('radio.2.1.modulation').count() == 0
    assert mission.page.locator('[data-fold="group.radio.2"] .mg-heard').first.inner_text() == 'FM'
    for unit in mission.group(mission.id)['radio']:
        second = unit['channels'][1]
        assert (second['channels'][0], second['channelsNames']) == (40.5, ['Sol'])
    mission.fill('radio.2.1.mhz', '300')
    assert '20' in mission.page.locator('.mg-channels [role=alert]:visible').inner_text()                   # its bands
    mission.choose('flight.pilots', 'High')
    assert mission.page.locator('.mg-channel').count() == 0
    assert mission.text('radio.noPlayer') in mission.page.locator('.mg-panel').inner_text()


def test_the_start_its_engines_its_stands_and_its_base(new_flight):
    mission = new_flight()
    start = lambda: mission.group(mission.id)['route'][0]
    stands = lambda: [unit['stand'] for unit in mission.group(mission.id)['units']]
    assert 'Rayak' in mission.summary('group.start')
    mission.fold('group.start')
    mission.step(lambda: mission.field('start.engines=hot').click(), 'op.start')
    assert start()['type'] == 'parkingHot'
    free = [name for name in mission.options('start.stand.0')[''] if name not in stands()]
    mission.step(lambda: mission.choose('start.stand.0', free[-1]), 'op.start')
    assert stands()[0] == free[-1]
    [first, second] = stands()
    mission.step(lambda: mission.choose('start.stand.0', second), 'op.start')
    assert stands() == [second, first]                                                    # they change places
    other = list(mission.options('start.base')[mission.text('start.bases.neutral')].values())[0]
    mission.step(lambda: mission.choose('start.base', other), 'op.start')
    assert f"base {start()['airbaseId']}" == other and start()['type'] == 'parkingHot'
    mission.step(lambda: mission.field('start.way=runway').click(), 'op.start')
    mission.step(lambda: mission.field('start.way=air').click(), 'op.start')
    assert start()['type'] == 'turningPoint' and mission.field('start.base').count() == 0
    mission.step(lambda: mission.field('start.way=parking').click(), 'op.start')
    assert start()['airbaseId'] is not None


def test_the_hour_of_the_start_and_players_who_wait(new_flight):
    mission = new_flight(player=False)
    start = lambda: mission.group(mission.id)['route'][0]
    mission.ask('set_date_time', startS=20400)                                             # 05:40
    mission.fold('group.start')
    mission.step(lambda: mission.fill('start.hour', '06:00'), 'op.start')
    assert (start()['etaS'], start()['type']) == (1200, 'parkingCold') and '06:00' in mission.summary('group.start')
    assert mission.text('start.hour.ai') in mission.page.locator('.mg-panel').inner_text()
    mission.choose('flight.pilots', 'Client')
    assert mission.text('start.hour.players', hour='06:00') in mission.page.locator('.mg-panel').inner_text()
    mission.step(lambda: mission.fill('start.hour', '05:40'), 'op.start')
    assert start()['etaS'] == 0 and mission.text('start.hour.players', hour='05:40') not in mission.page.locator('.mg-panel').inner_text()
    mission.fill('start.hour', '05:50')
    assert 'attendre les joueurs' in mission.page.locator('#toast').inner_text().lower()


def test_the_callsign_of_the_flight_and_the_numbers_of_its_aircraft(new_flight):
    mission = new_flight(count=3)
    units = lambda: [(unit['callsign'], unit['onboard']) for unit in mission.group(mission.id)['units']]
    numbers = [onboard for _, onboard in units()]
    assert mission.summary('group.callsign') == f"Enfield 1 · n° {', '.join(numbers)}"
    mission.fold('group.callsign')
    mission.step(lambda: mission.choose('callsign.name', 'Uzi'), 'op.callsign')
    mission.step(lambda: mission.fill('callsign.number', 4), 'op.callsign')
    assert [callsign for callsign, _ in units()] == ['Uzi41', 'Uzi42', 'Uzi43']
    mission.step(lambda: mission.fill('callsign.onboard.1', '77'), 'op.onboard')
    assert units()[1] == ('Uzi42', '077')
    mission.fill('callsign.onboard.2', '077')
    assert '077' in mission.page.locator('#toast').inner_text() and units()[2][1] == '077'     # said, and not refused: DCS lets it
    mission.fill('callsign.onboard.2', '7b')
    assert mission.text('callsign.figures') in mission.page.locator('.mg-refusal:visible').inner_text()


def test_where_a_callsign_is_a_number_each_aircraft_has_its_own(new_flight):
    mission = new_flight(side='red', country='Russia')
    mission.fold('group.callsign')
    assert mission.field('callsign.name').count() == 0
    mission.step(lambda: mission.fill('callsign.own.1', '305'), 'op.callsign')
    assert mission.group(mission.id)['units'][1]['callsign'] == '305' and '305' in mission.summary('group.callsign')


@pytest.mark.parametrize('width, height, finger', [(1440, 900, False), (390, 844, True)])
def test_a_route_that_ends_on_a_pad_may_come_down_there(new_flight, width, height, finger):
    mission = new_flight(width, height, touch=finger)
    page = mission.page
    pad = mission.ask('add_farp', side='blue', country='CJTF Blue', kind='singlePad', pos=ROUTE[1]['pos'])['groupId']
    last = lambda: mission.group(mission.id)['route'][-1]
    mission.ask('delete_waypoint', groupId=mission.id, index=2)
    mission.select('group', mission.id)
    mission.field('route.add').click()
    page.evaluate('id => missionGenerator.session.show({ kind: "group", id })', pad)
    box = page.locator(f'[data-grip="group {pad}"]').first.bounding_box()
    middle = (box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    page.touchscreen.tap(*middle) if finger else page.mouse.click(*middle)
    assert last()['type'] == 'turningPoint'                                                 # proposed, not done
    page.locator('#toast').get_by_text(mission.text('pad.land')).click()
    pads = [unit['id'] for unit in mission.group(pad)['units'] if unit['kind'] == 'Heliports']
    assert (last()['type'], last()['padUnitId']) == ('landRefuelRearm', pads[0])
    # and the same in the panel, at any time
    mission.tab('mission')
    index = len(mission.group(mission.id)['route']) - 1
    land = mission.field(f'point.{index}.land')
    assert land.is_checked()
    land.click()
    assert last()['type'] == 'turningPoint' and last()['padUnitId'] is None
    land.click()
    assert last()['type'] == 'landRefuelRearm'


def test_a_start_on_the_ground_is_shown_on_the_map(new_flight):
    mission = new_flight(start='groundCold', pos=ROUTE[0]['pos'])
    page = mission.page
    mission.fold('group.start')
    page.evaluate('ref => missionGenerator.session.show(ref)', {'kind': 'group', 'id': mission.id})
    before = mission.group(mission.id)
    mission.field('start.place').click()
    assert mission.text('pick.start.ground') in page.locator('.mg-pick').inner_text()
    page.keyboard.press('Escape')
    assert page.locator('.mg-pick').count() == 0 and mission.group(mission.id) == before
    mission.field('start.place').click()
    box = page.locator('#map').bounding_box()

    def touch():
        page.mouse.click(box['x'] + box['width'] / 2 + 60, box['y'] + box['height'] / 2 + 40)
    mission.step(touch, 'op.start')
    after = mission.group(mission.id)
    assert (after['x'], after['y']) != (before['x'], before['y']) and after['route'][0]['type'] == 'groundCold'
    assert mission.chosen()['id'] == mission.id and page.locator('.mg-pick').count() == 0
    mission.step(lambda: mission.fill('start.heading', 90), 'op.start')
    assert mission.group(mission.id)['units'][0]['headingDeg'] == pytest.approx(90)


def test_how_the_ai_behaves_from_the_start_or_from_a_point(new_flight):
    mission = new_flight(player=False)
    mission.fold('group.conduct')
    assert mission.field('conduct.swapSides').count() == 0                                # a helicopter has no such option
    mission.step(lambda: mission.choose('conduct.roe', 'designatedOnly'), 'op.conduct')
    assert (0, 2) in options(mission)[0] and mission.texts['conduct.roe.designatedOnly'] in mission.summary('group.conduct')
    mission.choose('conduct.from', '1')
    mission.fold('group.conduct.others')
    mission.step(lambda: mission.choose('conduct.silence', 'true'), 'op.conduct')
    assert options(mission)[1] == [(7, True)]
    mission.step(lambda: mission.choose('conduct.silence', ''), 'op.conduct')
    assert options(mission)[1] == []


def options(mission):
    """The options that each point of the route gives, by the numbers of DCS."""
    tasks = mission.ask('get_object', ref={'kind': 'group', 'id': mission.id}, parts=['tasks'])['object']['tasks']
    actions = [[entry['params'].get('action', {}) for entry in list(task['params']['tasks'] or [])] for task in tasks]
    return [[(one['params']['name'], one['params']['value']) for one in point if one.get('id') == 'Option'] for point in actions]


def test_the_settings_of_the_type(new_flight):
    mission = new_flight()
    mission.fold('group.fittings')
    mission.step(lambda: mission.field('fittings.ExhaustScreen').click(), 'op.fittings')
    mission.step(lambda: mission.fill('fittings.LeftEngineResource', 70), 'op.fittings')
    raw = mission.ask('get_object', ref={'kind': 'group', 'id': mission.id}, parts=['raw'])['object']['raw']['units']
    assert [(unit['AddPropAircraft']['ExhaustScreen'], unit['AddPropAircraft']['LeftEngineResource']) for unit in raw] == [(False, 70)] * 2
    assert mission.summary('group.fittings') == mission.texts['fittings.changed.other'].replace('{n}', '2')
    mission.fill('fittings.LeftEngineResource', 7.5)
    assert mission.page.locator('.mg-refusal:visible').count() == 1


def test_the_role_of_a_flight(new_flight):
    mission = new_flight()
    mission.step(lambda: mission.choose('flight.task', 'Escort'), 'op.role')
    assert mission.group(mission.id)['task'] == 'Escort'


def test_what_a_base_offers_to_those_who_come_during_the_game(new_flight):
    mission = new_flight()
    mission.tab('settings')
    mission.fold('settings.bases')
    mission.choose('bases.which', str(mission.base))
    stock = lambda: mission.ask('set_airbase', airbaseId=mission.base)['stock']
    before = stock()['dynamicSpawn']
    mission.step(lambda: mission.field('stock.dynamicSpawn').click(), 'op.stock')
    assert stock()['dynamicSpawn'] is not before
    assert mission.field('stock.dynamicSpawn').is_checked() is stock()['dynamicSpawn']


def test_how_many_there_are_in_the_stock_of_a_base(new_flight):
    mission = new_flight()
    amounts = lambda: mission.ask('set_airbase', airbaseId=mission.base)['stock']['amounts']
    mission.tab('settings')
    mission.fold('settings.bases')
    mission.choose('bases.which', str(mission.base))
    assert mission.summary('stock.amounts') == mission.text('stock.noLimit')
    mission.fold('stock.amounts')
    mission.step(lambda: mission.choose('stock.aircraft.add', 'Mi-24P'), 'op.stock')
    assert amounts()['aircraft'] == {'Mi-24P': 4}                                          # and none of the others
    mission.step(lambda: mission.fill('stock.aircraft.Mi-24P', 6), 'op.stock')
    mission.choose('stock.aircraft.add', 'Mi-8MT')
    mission.step(lambda: mission.fill('stock.aircraft.others', 2), 'op.stock')
    counted = amounts()['aircraft']
    assert (counted['Mi-24P'], counted['Mi-8MT'], counted['F-16C_50'], len(counted) > 100) == (6, 4, 2, True)
    assert mission.page.locator('.mg-stock').count() == 2
    mission.step(lambda: mission.field('stock.aircraft.Mi-8MT.remove').click(), 'op.stock')
    assert amounts()['aircraft']['Mi-8MT'] == 2 and mission.page.locator('.mg-stock').count() == 1
    mission.step(lambda: mission.fill('stock.fuel.jet', 40), 'op.stock')
    assert (amounts()['fuelT']['jet'], amounts()['fuelT']['diesel']) == (40, 100)
    # no list says which weapons there are: they are not proposed
    assert mission.field('stock.weapons').count() == 0
    assert mission.text('stock.weapons.unknown') in mission.page.locator('.mg-panel').inner_text()
    mission.step(lambda: mission.field('stock.unlimited').click(), 'op.stock')
    assert amounts() == {'aircraft': None, 'weapons': None, 'fuelT': None}


def test_looking_changes_nothing(online):
    """An opened mission comes out to the byte: every section of each of its flights can be opened and read, and writes nothing."""
    mission = online().with_terrain().draw('TIR-3', fighters=True, friendly=True)
    mission.edit()
    mission.page.evaluate('void (window.before = missionGenerator.store.state)')
    items = mission.ask('list_objects', kind='group', limit=100)['items']
    flights = [item['id'] for item in items if item['category'] in ('plane', 'helicopter')]
    assert flights
    for id in flights:
        mission.select('group', id)
        mission.tab('mission')
        mission.unfold()
        assert not re.search(r'undefined|NaN|null', mission.page.locator('.mg-panel').inner_text())
    assert mission.page.evaluate('missionGenerator.store.state === before')
