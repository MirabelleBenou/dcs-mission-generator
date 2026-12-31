"""The radar aircraft and the tanker of a draw: the two boxes of the order, what is said of them, and a flight that goes by the tanker."""
import pytest

from checks import OVERFLOW, SMALL_TARGETS

BOTH = pytest.mark.parametrize('width, height, touch', [(800, 1090, True), (1440, 900, False)])
JETS = dict(type='F-16C_50', count=2, side='blue', period='modern')
OF_THE_DRAW = """slot => {
  const { store } = missionGenerator, { groups } = store.state.meta;
  return Object.keys(groups).filter(id => groups[id].slot === slot).map(id =>
    store.run('get_object', { ref: { kind: 'group', id: Number(id) }, parts: ['units', 'route'] }).object);
}"""


def plain(text):
    return text.replace('\u00a0', ' ').replace('\u202f', ' ')


def of_slot(mission, slot):
    return mission.page.evaluate(OF_THE_DRAW, slot)


def note_of(mission, name):
    """What stands under a box."""
    return plain(mission.page.locator(f'.mg-panel label:has([name="{name}"]) small').inner_text())


def start(online, width=1440, height=900, touch=False, flown=JETS):
    mission = online(width, height, touch=touch).with_terrain()
    mission.start('generate', flown=flown)
    return mission


def drawn(mission, seed='POSTS'):
    mission.order(seed)
    mission.button('order.generate').click()
    mission.page.wait_for_function('missionGenerator.store')


@BOTH
def test_two_boxes_put_them_and_the_draw_counts_them(online, width, height, touch):
    mission = start(online, width, height, touch)
    page, press = mission.page, lambda box: box.tap() if touch else box.click()
    mission.unfold()
    boxes = [mission.field(f'order.{name}') for name in ('awacs', 'tanker')]
    assert not any(box.is_checked() for box in boxes)
    assert note_of(mission, 'order.awacs') == 'E-3A.' and note_of(mission, 'order.tanker') == 'KC-135.'
    for box in boxes:
        press(box)
    assert all(box.is_checked() for box in boxes)
    assert mission.summary('order.others') == 'radar volant · ravitailleur'
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    drawn(mission)
    assert '1 radar volant, 1 ravitailleur' in plain(page.locator('#toast').inner_text())
    [radar], [tanker] = of_slot(mission, 'awacs'), of_slot(mission, 'tanker')
    assert (radar['units'][0]['type'], tanker['units'][0]['type']) == ('E-3A', 'KC-135')
    form = page.evaluate('missionGenerator.store.state.meta.generator.order')
    assert form['form']['awacs'] and form['extras']['tanker']


def test_without_the_boxes_the_order_says_nothing_of_them(online):
    mission = start(online)
    drawn(mission)
    order = mission.page.evaluate('missionGenerator.store.state.meta.generator.order')
    assert order['extras'].keys() == {'fighters', 'patrols', 'friendly'} and not {'awacs', 'tanker'} & order['form'].keys()


def test_a_box_says_that_a_year_has_none_and_whom_no_tanker_serves(online):
    mission = start(online, flown=dict(JETS, side='red'))
    mission.unfold()
    assert note_of(mission, 'order.tanker') == 'Ravitailleur : aucun ne sert cet appareil (F-16C) dans ce camp cette année-là.'
    drawn(mission)
    mission.run('set_date_time', {'date': '2000-06-01'})
    mission = start(online, flown=dict(type='Mi-24P', count=2, side='red', period='coldWar'))
    drawn(mission)
    mission.run('set_date_time', {'date': '1970-06-01'})
    mission.unfold()
    mission.in_panel('list.changeOrder').click()
    mission.unfold()
    said = note_of(mission, 'order.awacs')
    assert said.startswith('A-50, d’une autre époque (depuis 19'), said


def test_a_flight_beyond_its_fuel_gets_a_tanker_in_one_touch_and_goes_by_it_when_asked(online):
    mission = start(online)
    page = mission.page
    drawn(mission)
    placed = "Object.keys(missionGenerator.store.state.meta.groups).length"
    count = page.evaluate(placed)
    generator = page.evaluate('missionGenerator.store.state.meta.generator')
    said = {'role': 'flight', 'code': 'BEYOND_FUEL', 'params': {'type': 'F-16C_50', 'lengthM': 1200000, 'rangeM': 900000}}
    mission.run('set_generator', {**generator, 'refused': [said]})
    mission.unfold()
    [flight] = of_slot(mission, 'flight1')
    objective = of_slot(mission, 'objective')
    mission.field('draw.addTanker').click()
    [tanker] = of_slot(mission, 'tanker')
    assert of_slot(mission, 'objective') == objective and of_slot(mission, 'flight1') == [flight]
    assert page.evaluate(placed) == count + 1
    # the box is there, and nobody has ticked it
    mission.edit()
    mission.select('group', flight['id'])
    mission.tab('mission')
    mission.unfold()
    box = mission.field('route.refuel')
    assert not box.is_checked() and tanker['name'] == 'TKR-01'
    box.click()
    names = [point['name'] for point in mission.group(flight['id'])['route']]
    assert names.index('AAR-2') == names.index('AAR') + 1 < names.index('IP')
    assert mission.field('route.refuel').is_checked()
    # the list no longer asks for tanks or another aircraft: it says what is planned
    now = page.evaluate('missionGenerator.store.state.meta.generator')
    mission.run('set_generator', {**now, 'refused': [said]})
    mission.select_nothing()
    mission.unfold()
    warnings = page.locator('.mg-list .mg-warnings').inner_text()
    planned = mission.texts['draw.BEYOND_FUEL.tanker'].rsplit('{range}', 1)[1]
    assert planned in warnings and mission.texts['draw.goByTanker'] not in warnings
    mission.select('group', flight['id'])
    mission.unfold()
    mission.field('route.refuel').click()
    back = mission.group(flight['id'])['route']
    # the hours are worked out again: the same, but for the last digit of a sum
    assert [point.pop('etaS') for point in back] == pytest.approx([point.pop('etaS') for point in flight['route']])
    assert back == flight['route']


def test_a_draw_where_nobody_refuels_says_it_as_a_note(online):
    mission = online().with_terrain()
    mission.start('generate')
    mission.unfold()
    mission.field('order.tanker').check()
    drawn(mission)
    mission.tab('mission')
    said = 'aucun des appareils demandés ne se ravitaille'
    assert mission.page.locator('.mg-panel .mg-note', has_text=said).count() == 1
    assert mission.page.locator('.mg-panel .mg-warnings li', has_text=said).count() == 0
