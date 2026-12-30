"""What is typed is kept: a field that is left writes the mission, and the mission writes the panel again, under the hand of the user who is
already in the next field."""
import pytest

ROUTE = [{'pos': {'x': 50400, 'y': 12600}}, {'pos': {'x': 60400, 'y': 17600}}, {'pos': {'x': 61400, 'y': 18600}}]
FROM = {'x': 40400, 'y': 7600}
HANDS = pytest.mark.parametrize('hand', ['finger', 'mouse', 'Tab'])
MOST = 24                                                              # of a panel: the forty channels of a radio are all alike


def a_flight(mission):
    mission.start('blank')
    return mission.ask('add_flight', side='blue', country='CJTF Blue', type='Mi-24P', count=2, player=True, start='air', pos=FROM,
                       route=ROUTE)['groupId']


def flight(mission):
    mission.select('group', a_flight(mission))


def convoy(mission):
    mission.start('blank')
    group = mission.ask('add_group', side='red', country='USSR', name='Colonne', pos=FROM,
                        route=[{'pos': {'x': 41400, 'y': 8600}}],
                        units=[{'type': 'T-55', 'count': 3}])['groupId']
    mission.select('group', group)


def order(mission):
    mission.start('generate')


def settings(mission):
    mission.start('blank')
    mission.tab('settings')


def sentence(mission):
    group = a_flight(mission)
    foe = mission.ask('add_group', side='red', country='USSR', name='Renfort', pos=FROM, units=[{'type': 'T-55', 'count': 3}])['groupId']
    mission.run('add_trigger', {'recipe': 'playerNear', 'name': 'x', 'values': {'flightId': group, 'distanceM': 5000, 'spawnId': foe,
                                                                                 'around': {'kind': 'group', 'id': foe}}})
    mission.tab('triggers')


FIELDS = """() => [...document.querySelectorAll('.mg-panel input, .mg-panel textarea')]
  .filter(field => field.checkVisibility() && field.name && !field.disabled && !field.readOnly
    && !['checkbox', 'radio', 'range', 'file', 'time', 'date', 'search'].includes(field.type))
  .map(field => ({ name: field.name, isNumber: Boolean(field.inputMode), value: field.value }))"""


AT_THE_END = """() => { const panel = document.querySelector('.mg-panel');
  return panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1; }"""                  # nothing is left to scroll


def typed_in(field, i):
    """Something else than what is there, that the field takes: a number close to its own, or a word."""
    if field['name'].startswith('callsign.onboard'):                   # three figures: a word would be refused, and keep the hand
        return str(100 + i)
    if not field['isNumber']:
        return f'Essai {i}'
    now = float((field['value'] or '1').replace('\u202f', '').replace('\u00a0', '').replace(' ', '').replace(',', '.'))
    return str(int(now) + 1 if now < 3 else int(now) - 1)


@HANDS
@pytest.mark.parametrize('panel', [flight, convoy, order, settings, sentence], ids=lambda panel: panel.__name__)
def test_the_next_field_is_in_hand_and_keeps_what_is_typed(online, panel, hand):
    mission = online(1440 if hand != 'finger' else 1024, 900, touch=hand == 'finger').with_terrain()
    page = mission.page
    panel(mission)
    if hand != 'finger' and panel in (flight, convoy):
        mission.edit()                                                 # beside the map in read mode, the list stays
    mission.tab({'settings': 'settings', 'sentence': 'triggers'}.get(panel.__name__, 'mission'))
    mission.unfold()
    if panel is sentence:                                              # a number of the sentence opens under it
        if not page.evaluate(FIELDS):
            page.locator('.mg-panel [name$=".distanceM"]').first.click()
    fields = page.evaluate(FIELDS)[:MOST]
    assert len(fields) >= {'sentence': 1, 'order': 2}.get(panel.__name__, 4), fields
    place = lambda name: mission.field(name).first.bounding_box()['y']
    lost = []
    for i, field in enumerate(fields):
        name = field['name']
        target = mission.field(name).first
        if hand == 'Tab':
            target.focus() if i == 0 else page.keyboard.press('Tab')
            name = page.evaluate('document.activeElement.name')        # the next one, whatever it is
            if not page.evaluate("document.activeElement.matches('.mg-panel input:not([type=checkbox]), .mg-panel textarea')"):
                if not page.evaluate("document.activeElement.closest('.mg-panel') !== null"):
                    lost.append(f'{i}: Tab went out of the panel')
                    break
                continue
            field = next((one for one in page.evaluate(FIELDS) if one['name'] == name), None)
            if field is None:
                continue
        else:
            target.scroll_into_view_if_needed()
            before, alerts = place(name), page.locator('.mg-panel [role=alert]:visible').count()
            target.tap() if hand == 'finger' else target.click()
            page.wait_for_timeout(40)
            refused = page.locator('.mg-panel [role=alert]:visible').count() != alerts     # its reason takes a line, in sight
            if abs(place(name) - before) > 2 and not refused and not page.evaluate(AT_THE_END):
                lost.append(f'{name}: it moved by {place(name) - before:.0f} px')
        page.keyboard.press('Control+a')
        text = typed_in(field, i)
        page.keyboard.type(text)
        if mission.field(name).first.input_value() != text:
            lost.append(f'{name}: {text} is lost')
    assert lost == []


def test_a_text_that_was_refused_stays_with_its_reason_whatever_changes_next(online):
    mission = online().with_terrain()
    flight(mission)
    mission.tab('mission')
    mission.edit()
    mission.unfold()
    mission.fill('radio.1.2.mhz', 999)
    why = mission.page.locator('.mg-field:has([name="radio.1.2.mhz"]) [role=alert]')
    said = why.inner_text()
    mission.fill('radio.1.3.name', 'Tour')
    assert mission.field('radio.1.2.mhz').input_value() == '999' and why.inner_text() == said
    mission.fill('radio.1.2.mhz', 131)
    assert not why.is_visible() and mission.field('radio.1.2.mhz').input_value() == '131'


@pytest.mark.parametrize('leaves', ['Enter', 'the next field'])
def test_an_hour_is_heard_once_it_is_whole(online, leaves):
    mission = online().with_terrain()
    settings(mission)
    page, field = mission.page, mission.field('settings.time')
    start = lambda: mission.ask('describe_mission')['mission']['startS']
    before = start()
    box = field.bounding_box()
    page.mouse.click(box['x'] + 14, box['y'] + box['height'] / 2)
    for digit in '071':
        page.keyboard.type(digit)
        page.wait_for_timeout(30)
        assert start() == before
    page.keyboard.type('5')
    page.keyboard.press('Enter') if leaves == 'Enter' else mission.field('settings.name').click()
    page.wait_for_timeout(50)
    assert start() == 7 * 3600 + 15 * 60 and field.input_value() == '07:15'


@pytest.mark.parametrize('touch', [True, False])
def test_the_button_that_is_touched_after_a_field_needs_one_touch(online, touch):
    mission = online(1024 if touch else 1440, 900, touch=touch).with_terrain()
    settings(mission)
    page = mission.page
    press = lambda target: target.tap() if touch else target.click()
    name = mission.field('settings.name')
    press(name)
    page.keyboard.type('Orage')
    press(mission.button('foot.finish'))
    page.get_by_role('dialog').wait_for()
    assert mission.ask('describe_mission')['mission']['title'] == 'Orage'
    page.keyboard.press('Escape')
    # and a box, whose own change comes after that of the field
    mission.unfold()
    box = mission.field('stock.dynamicSpawn')
    before = box.is_checked()
    press(name)
    page.keyboard.press('Control+a')
    page.keyboard.type('Tonnerre')
    box.scroll_into_view_if_needed()
    press(box)
    page.wait_for_timeout(60)
    assert mission.field('stock.dynamicSpawn').is_checked() is not before
    assert mission.ask('describe_mission')['mission']['title'] == 'Tonnerre'


def test_a_list_of_the_route_planner_takes_what_is_searched_with_the_keyboard(online):
    mission = online().with_terrain()
    settings(mission)
    mission.unfold()
    page = mission.page
    trigger = page.locator('.mg-panel .tbm-trigger:has(+ [name="bases.which"])')
    trigger.scroll_into_view_if_needed()
    trigger.click()
    page.keyboard.type('Rayak')
    page.keyboard.press('Enter')
    page.wait_for_timeout(60)
    wanted = mission.field('bases.which').locator('option', has_text='Rayak').first.get_attribute('value')
    assert mission.field('bases.which').input_value() == wanted
    # the panel is not held by a list that is closed
    mission.run('set_briefing', {'title': 'Orage'})
    page.wait_for_timeout(60)
    assert mission.field('settings.name').input_value() == 'Orage'
