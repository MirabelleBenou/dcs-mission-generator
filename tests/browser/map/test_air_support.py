"""Radar aircraft and tankers, as someone puts them: from the window of the templates, one tap, then the card of the flight."""
import pytest

from checks import OVERFLOW
from editor import FIELD, TEXTS, Editor

OTHER_END = (FIELD[0] - 4000, FIELD[1] + 4500)
NEARBY = (FIELD[0] + 15000, FIELD[1] + 15000)     # a finger on a flight chooses it, whatever the tool


def take(editor, kind, side='blue'):
    """The tool, from the window of the templates."""
    editor.tool('template')
    editor.page.locator(f'.mg-window [name="templates.{kind}"]').click()
    assert editor.tool_in_hand() == 'support'
    editor.page.locator('.mg-tool-options').get_by_role('radio', name=TEXTS[f'side.{side}']).click()


def put(editor, kind, place=FIELD, side='blue'):
    take(editor, kind, side)
    editor.look(place, 11)
    editor.tap(place)
    return editor.chosen()[1]


def card(editor):
    """The section « Circuit » of the card, open and in sight."""
    details = editor.page.locator('[name="choose-details"]')
    if editor.finger and not editor.page.locator('[data-fold="group.support"]').first.is_visible():
        details.click()
    head = editor.page.locator('[data-fold="group.support"] .ui-fold-head').first
    if head.get_attribute('aria-expanded') == 'false':
        head.click()
    return editor.page.locator('[data-fold="group.support"]').first


def route_of(editor, group_id):
    return editor.group(group_id)['route']


def test_one_tap_puts_a_tanker_and_a_second_one_shows_the_other_end(editor):
    group_id = put(editor, 'tanker')
    first = route_of(editor, group_id)
    assert 'axe 090°' in editor.message()          # nobody on the other side: to the east
    assert [round(first[1][axis]) for axis in 'xy'] == pytest.approx(FIELD, abs=60)
    # the terrain of the tests is a small one: the circuit is as long as it lets it be
    assert 5000 < ((first[2]['x'] - first[1]['x']) ** 2 + (first[2]['y'] - first[1]['y']) ** 2) ** .5 < 60001
    assert editor.tool_in_hand() == 'support'
    editor.tap(OTHER_END)
    then = route_of(editor, group_id)
    assert [round(then[2][axis]) for axis in 'xy'] == pytest.approx(OTHER_END, abs=60)
    assert [then[1][axis] for axis in 'xy'] == pytest.approx([first[1][axis] for axis in 'xy'], abs=1)
    assert editor.tool_in_hand() == 'choose' and editor.chosen()[:2] == ('group', group_id)


def test_the_circuit_can_be_kept_as_it_is(editor):
    group_id = put(editor, 'awacs')
    editor.button('tool.support.done').click()
    assert editor.tool_in_hand() == 'choose' and editor.group(group_id)['units'][0]['type'] == 'E-3A'


@pytest.fixture(params=['tablet', 'desk'])
def seated(request, open_page):
    """Without a terrain: nothing is off the map."""
    page = open_page(800, 1090, touch=True) if request.param == 'tablet' else open_page()
    return Editor(page, request.param == 'tablet').start(terrain=False)


def fill(editor, name, value):
    control = editor.page.locator(f'[name="{name}"]')
    control.fill(str(value))
    control.press('Tab')


def test_its_card_changes_the_circuit_and_how_it_is_found(seated):
    editor, page = seated, seated.page
    group_id = put(editor, 'tanker')
    editor.button('tool.support.done').click()
    box = card(editor)
    fill(editor, 'support.axis', 0)
    fill(editor, 'support.length', 40)
    fill(editor, 'support.height', 5000)
    fill(editor, 'support.speed', 250)
    fill(editor, 'support.mhz', 305.5)
    fill(editor, 'support.tacan.channel', 33)
    fill(editor, 'support.tacan.callsign', 'abc')
    box.get_by_role('radio', name='X', exact=True).click()
    box.get_by_label(TEXTS['support.immortal']).click()
    group, route = editor.group(group_id), route_of(editor, group_id)
    assert (round(route[2]['x'] - route[1]['x']), round(route[2]['y'] - route[1]['y'])) == pytest.approx((40000, 0), abs=5)
    assert {point['altM'] for point in route} == {5000} and group['frequencyMhz'] == 305.5 and group['orders']['immortal'] is True
    assert '33X' in page.locator('[data-fold="group.support"] .ui-fold-head').first.inner_text()
    assert page.locator('[name="support.speed"]').input_value() == '250'
    assert not page.evaluate(OVERFLOW)


def test_a_speed_typed_before_the_card_is_written_again_goes_by_the_new_height(seated):
    editor, page = seated, seated.page
    group_id = put(editor, 'tanker')
    editor.button('tool.support.done').click()
    card(editor)
    fill(editor, 'support.height', 7000)
    # in one go: the speed is being typed when the height is heard, so the card waits, and the speed is heard by the old one
    page.evaluate("""() => {
      const [height, speed] = ['support.height', 'support.speed'].map(name => document.querySelector(`[name="${name}"]`));
      speed.focus();
      speed.value = '250';
      speed.dispatchEvent(new Event('input', { bubbles: true }));
      height.value = '5000';
      height.dispatchEvent(new Event('change', { bubbles: true }));
      speed.dispatchEvent(new Event('change', { bubbles: true }));
      speed.blur();
    }""")
    assert {point['altM'] for point in route_of(editor, group_id)} == {5000}
    assert page.locator('[name="support.speed"]').input_value() == '250'


def test_the_card_says_whom_a_tanker_serves(seated):
    editor, page = seated, seated.page
    for type_, name in (('F-16C_50', 'Vipere'), ('FA-18C_hornet', 'Frelon'), ('A-10C_2', 'Phaco'), ('MiG-21Bis', 'Poisson')):
        editor.ask('add_flight', side='blue', country='CJTF Blue', type=type_, count=1, player=True, start='air', name=name,
                   pos=dict(zip('xy', NEARBY)), route=[{'pos': {'x': NEARBY[0] + 9000, 'y': NEARBY[1]}}])
    put(editor, 'tanker')
    editor.button('tool.support.done').click()
    lines = card(editor).locator('li[data-clients]')
    said = {line.get_attribute('data-clients'): line.inner_text() for line in lines.all()}
    assert 'Vipere' in said['yes'] and 'Frelon' in said['other'] and 'panier' in said['other']
    assert 'Phaco' in said['reach'] and 'trop rapide' in said['reach'] and 'Poisson' in said['never']


def test_an_escort_is_one_button_away(seated):
    editor, page = seated, seated.page
    group_id = put(editor, 'tanker')
    editor.button('tool.support.done').click()
    card(editor).locator('[name="support.escort"]').click()
    escort = max(group['id'] for group in editor.groups())
    assert escort != group_id and editor.group(escort)['task'] == 'Escort'
    editor.choose('group', group_id)
    card(editor).get_by_role('button', name=editor.group(escort)['name']).click()
    assert editor.chosen()[1] == escort


def test_a_tanker_of_a_file_shows_the_same_card_and_is_not_written_again(open_page, small_miz):
    editor = Editor(open_page()).open(small_miz())
    page = editor.page
    before = page.evaluate('void (window.was = missionGenerator.store.state)')
    page.locator('#tapmode [data-tap=wp]').click()
    [tanker] = [group['id'] for group in editor.groups() if group['task'] == 'Refueling']
    editor.choose('group', tanker)
    box = card(editor)
    assert TEXTS['support.circle'] in box.inner_text() and before is None
    assert page.evaluate('missionGenerator.store.state === window.was')
    box.locator('[name="support.toOval"]').click()
    assert page.locator('[name="support.length"]').input_value() == '60'


def names_in(box):
    """Its controls, by their names."""
    return box.locator('input, select, button').evaluate_all('all => [...new Set(all.map(one => one.name))].filter(Boolean)')


def test_one_with_a_crew_of_the_ai_from_the_tool_of_the_flights_has_the_same_card(seated):
    editor, page = seated, seated.page
    group_id = put(editor, 'tanker')
    editor.button('tool.support.done').click()
    usual, called = names_in(card(editor)), editor.group(group_id)['units'][0]['type']
    editor.ask('add_flight', side='blue', country='CJTF Blue', type=called, count=1, player=False, start='air', name='Citerne',
               pos=dict(zip('xy', NEARBY)), route=[{'pos': {'x': NEARBY[0], 'y': NEARBY[1] + 40000}}])
    [other] = [group['id'] for group in editor.groups() if group['name'] == 'Citerne']
    editor.choose('group', other)
    box = card(editor)
    assert TEXTS['support.none'] in box.inner_text()
    box.locator('[name="support.make"]').click()
    assert page.locator('[name="support.length"]').input_value() == '60'
    assert names_in(card(editor)) == usual
    assert not page.evaluate(OVERFLOW)


def in_hand(editor, type_):
    """The tool of the flights, for the AI, with this type."""
    editor.tool('flight', flown=None)
    editor.page.evaluate("type => missionGenerator.session.tool.set('flight', { who: 'ai', type })", type_)


def test_the_tool_of_the_flights_puts_one_as_the_templates_do(editor):
    like = editor.group(put(editor, 'tanker'))
    editor.undo()
    editor.page.evaluate('missionGenerator.session.selection.set(null)')
    in_hand(editor, 'KC-135')
    assert editor.page.locator('.mg-tool-options [name="tool-count"]').count() == 0          # one aircraft, in its circuit
    editor.tap(FIELD)
    [group_id] = [group['id'] for group in editor.groups()]
    first = editor.group(group_id)
    for one in (like, first):
        one.pop('id')
        [unit] = one['units']
        unit.pop('id')
    assert first == like and first['route'][1]['altM'] == 6700
    assert editor.tool_in_hand() == 'flight'
    editor.tap(OTHER_END)
    then = route_of(editor, group_id)
    assert [round(then[2][axis]) for axis in 'xy'] == pytest.approx(OTHER_END, abs=60)
    assert editor.tool_in_hand() == 'choose' and editor.chosen()[:2] == ('group', group_id)


def test_two_tankers_of_that_tool_have_a_channel_and_a_frequency_each(seated):
    for place in (FIELD, NEARBY):
        in_hand(seated, 'KC-135')
        seated.look(place, 10)
        seated.tap(place)
        seated.button('tool.support.done').click()
        assert seated.tool_in_hand() == 'choose'
    found = []
    for group in seated.groups():
        seated.choose('group', group['id'])
        section = card(seated)
        found.append([section.locator(f'[name="support.{name}"]').input_value() for name in ('tacan.channel', 'mhz')])
    (channel, mhz), (other, else_mhz) = found
    assert (channel, other) == ('51', '52') and mhz != else_mhz


def test_a_flight_of_players_in_such_a_type_is_no_support(editor):
    in_hand(editor, 'KC-135')
    editor.page.locator('[name="tool-who=players"]').click()
    options = editor.page.evaluate('missionGenerator.session.tool.get().options')
    assert options['who'] == 'players' and options['type'] is None
