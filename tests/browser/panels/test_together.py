"""Several flights that work together: what the AI does for each, the hours of each on the timeline, and the same in the briefing."""
import json
import math
import re

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from user import HIND, draw_together, players_everywhere


def cards(mission):
    """What the cards ask for: « 4 Mi-24P », « 2 Mirage-F1CE cap »."""
    found = []
    mission.unfold()                                                  # several flights are a line each
    for i in range(mission.page.locator('.mg-panel [name^="order.type."]').count()):
        count, name, role = (mission.field(f'order.{what}.{i}').input_value() for what in ('count', 'type', 'role'))
        found.append(f'{count} {name} {role}'.strip())
    return found


def ticked(mission, index=0):
    """What the AI does for the flight at a place of the order."""
    boxes = mission.page.locator(f'.mg-panel [name^="order.support.{index}."]:checked')
    return [name.split('.')[-1] for name in boxes.evaluate_all('list => list.map(({ name }) => name)')]


def test_the_flight_that_was_said_is_alone_when_nothing_else_was_touched(online):
    mission = online().with_terrain()
    mission.start('generate')
    mission.button('order.generate').click()
    mission.page.wait_for_function('missionGenerator.store')
    assert mission.page.evaluate('missionGenerator.store.state.meta.generator.order.players.flights') == [{'type': 'Mi-24P', 'count': 4}]
    mission.unfold()
    assert mission.page.locator('.mg-timeline').count() == 0          # a flight alone has nobody to wait for


@pytest.mark.parametrize('width, touch, language', [(390, True, 'fr'), (1024, True, 'en'), (1440, False, 'fr')])
def test_a_box_brings_what_the_ai_does_for_a_flight_and_it_can_still_be_changed(online, width, touch, language):
    mission = online(width, 844, touch=touch, language=language).with_terrain()
    page, press = mission.page, lambda name: mission.field(name).tap() if touch else mission.field(name).click()
    mission.start('generate')
    mission.choose('order.type.0', 'F-4E-45MC')
    assert ticked(mission) == [] and mission.text('order.with.nobody') in mission.summary('order.players')
    for role in ('cap', 'sead', 'escort'):
        press(f'order.support.0.{role}')
    assert ticked(mission) == ['cap', 'sead', 'escort']
    line = mission.summary('order.players')
    assert all(mission.text(f'order.with.{role}') in line for role in ('cap', 'sead', 'escort')), line
    # a line says in what each one comes, and that nobody chose it
    comes = page.locator('.mg-support .mg-section-title')
    assert [text.endswith(mission.text('order.any')) for text in comes.all_inner_texts()] == [True] * 3
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    models = lambda: page.evaluate("[...document.querySelectorAll('.mg-support .mg-section-title')].map(e => e.innerText.split(',')[0])")
    western = models()
    press('order.side=red')                                           # what the East flew that year, which had nothing against radars
    assert ticked(mission) == ['cap', 'escort'] and not set(models()) & set(western)
    assert mission.field('order.support.0.sead').is_disabled()
    assert page.get_by_text(mission.text('order.supports.missing.red', year=1990)).is_visible()
    press('order.period=modern')
    press('order.support.0.sead')
    assert ticked(mission) == ['cap', 'sead', 'escort']
    mission.unfold()
    mission.fill('order.count.1', 4)
    mission.choose('order.type.1', 'MiG-29A')
    assert mission.text('order.any') not in comes.first.inner_text() and comes.first.inner_text().startswith('4')
    # whoever holds the sky has nobody above him, and no company
    mission.choose('order.role.0', 'cap')
    assert ticked(mission) == ['sead'] and mission.field('order.support.0.cap').count() == 0
    mission.choose('order.role.0', '')
    assert ticked(mission) == ['sead'] and mission.field('order.support.0.escort').is_visible()
    assert page.evaluate(OVERFLOW) == []


FOLDED = '[data-fold="mission.timeline"] .ui-fold-head[aria-expanded=false]'


def lines(mission):
    """The bars of the timeline, unfolded: with more than three flights it starts folded."""
    folded = mission.page.locator(FOLDED)
    if folded.count():
        folded.click()
    return mission.page.locator('.mg-time-line')


@pytest.mark.parametrize('width, way', [(390, 'finger'), (1024, 'finger'), (1024, 'mouse'), (1440, 'keyboard')])
def test_the_timeline_fits_the_screen_and_a_bar_chooses_its_flight(online, width, way):
    mission = online(width, 844, touch=way == 'finger').with_terrain()
    page = mission.page
    draw_together(mission)
    if width < 1024:
        mission.tab('mission')
    team = page.evaluate('missionGenerator.store.state.meta.generator.summary.package')
    arriving = sorted(team['flights'], key=lambda flight: flight['onStationS'])
    # each flight in the order in which it arrives, and under it what the AI does for it
    ranks = [name for one in arriving if 'forId' not in one
             for name in (one['name'], *(other['name'] for other in arriving if other.get('forId') == one['groupId']))]
    assert lines(mission).locator('b').all_inner_texts() == ranks and len(ranks) == 4
    served = next(one['name'] for one in arriving if one['slot'] == 'flight1')
    under = page.locator('.mg-time-line.mg-serves').all_inner_texts()
    assert len(under) == 2 and all(mission.text(f'serves.{role}', name=served) in '\n'.join(under) for role in ('cap', 'sead'))
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    # each bar is inside its line, and H is in the middle of all of them
    for bar in page.locator('.mg-time-bar').all():
        box = bar.bounding_box()
        for part in bar.locator('i').all():
            inside = part.bounding_box()
            assert box['x'] - 1 <= inside['x'] and inside['x'] + inside['width'] <= box['x'] + box['width'] + 1
    second = lines(mission).nth(1)
    name = second.locator('b').inner_text()
    if way == 'keyboard':
        lines(mission).nth(0).focus()
        page.keyboard.press('Tab')
        page.keyboard.press('Enter')
    else:
        second.tap() if way == 'finger' else second.click()
    chosen = mission.chosen()
    assert chosen['kind'] == 'group' and mission.group(chosen['id'])['name'] == name
    assert page.evaluate(OVERFLOW) == []


# where the groups and the points of their routes are on the screen, and what is left of the map above what stands at its bottom
SEEN = """() => {
  const { store } = missionGenerator, map = RPMM.map(), frame = map.getContainer().getBoundingClientRect();
  const groups = store.run('list_objects', { kind: 'group', limit: 1000 }, 'x').items
    .map(({ id }) => store.run('get_object', { ref: { kind: 'group', id }, parts: ['route'] }, 'x').object);
  const standing = [...document.querySelectorAll('.mg-tools, .mg-card-map')].filter(({ offsetHeight }) => offsetHeight);
  const spot = ({ x, y }) => {
    const { lat, lon } = RPMM.dcsToLl('Syria', x, y), at = map.latLngToContainerPoint([lat, lon]);
    return [frame.left + at.x, frame.top + at.y];
  };
  return { frame: [frame.left, frame.top, frame.right, Math.min(frame.bottom, ...standing.map(e => e.getBoundingClientRect().top))],
    spots: Object.fromEntries(groups.map(({ name, x, y, route }) => [name, [{ x, y }, ...route].map(spot)])) };
}"""


def outside(frame, spots):
    left, top, right, bottom = frame
    return [spot for spot in spots if not (left < spot[0] < right and top < spot[1] < bottom)]


def fly_by_themselves(mission):
    """Three flights of the AI that serve nobody in particular: each has its base to choose."""
    for i, role in enumerate(('strike', 'cap', 'sead'), 1):
        mission.field('order.addOther').click()
        mission.choose(f'order.role.{i}', role)


@pytest.mark.parametrize('width, touch, way', [(1440, False, 'read'), (1440, False, 'profile'), (1024, True, 'edit'), (390, True, 'read')])
def test_a_draw_is_shown_whole_with_the_flights_of_the_ai(online, width, touch, way):
    mission = online(width, 844, touch=touch).with_terrain()
    page = mission.page
    if way == 'profile':
        page.locator('#btn-display').click()
        page.locator('#dsp-panel [data-k=profile]').click()
        page.keyboard.press('Escape')
    draw_together(mission)
    if way == 'edit':
        mission.edit()
        mission.button('order.again').click()
        page.wait_for_function("missionGenerator.store.state.meta.generator.order.seed !== 'TIR-1'")
    page.wait_for_timeout(300)                                         # the profile takes its place under the map
    seen = page.evaluate(SEEN)
    assert {'FLT-01', 'FLT-02', 'FLT-03', 'FLT-04'} <= set(seen['spots']), sorted(seen['spots'])
    assert {name: lost for name, spots in seen['spots'].items() if (lost := outside(seen['frame'], spots))} == {}


def named_by_hand(mission):
    """The flights of the AI get a name from the user, who keeps them so; gives these names."""
    items = mission.ask('list_objects', kind='group', limit=200)['items']
    names = {'FLT-02': 'Attaque 2', 'FLT-03': 'Couverture 3', 'FLT-04': 'Radars 4'}
    for item in items:
        if item['name'] in names:
            mission.ask('set_group', groupId=item['id'], name=names[item['name']])
    return set(names.values())


@pytest.mark.parametrize('width, touch', [(1440, False), (390, True)])
def test_another_draw_is_shown_with_the_flights_that_somebody_named(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    page = mission.page

    def far_apart(mission):
        fly_by_themselves(mission)
        for i, field in enumerate(('Hariri', 'Palmyra', 'Palmyra', 'Palmyra')):
            base = mission.field(f'order.base.{i}').locator('option', has_text=field).first.get_attribute('value')
            mission.choose(f'order.base.{i}', base)
    draw_together(mission, before=far_apart)
    kept = named_by_hand(mission)
    if touch:
        mission.tab('mission')
    mission.unfold()
    mission.button('list.changeOrder').click()
    mission.unfold()
    mission.fill('order.seed', 'TIR-2')
    mission.button('order.generate').click()
    page.wait_for_function("missionGenerator.store.state.meta.generator.order.seed === 'TIR-2'")
    if touch:
        mission.tab('map')
    seen = page.evaluate(SEEN)
    assert kept <= set(seen['spots'])
    assert {name: lost for name in kept if (lost := outside(seen['frame'], seen['spots'][name]))} == {}


def main_flight(mission):
    return mission.page.evaluate("""() => {
      const { atS, flights } = missionGenerator.store.state.meta.generator.summary.package;
      return flights.find(flight => flight.atS === atS).name;
    }""")


@pytest.mark.parametrize('seed', ['TEL-1', 'TEL-2', 'TEL-3'])
def test_on_a_phone_the_routes_bear_letters_when_there_is_no_room_for_all_the_names(online, seed):
    mission = online(390, 844, touch=True).with_terrain()
    draw_together(mission, seed=seed)
    mission.tab('map')
    mission.page.wait_for_timeout(100)
    said = tags(mission)
    assert [said.count(letter) for letter in 'ABCD'] == [1] * 4, said
    assert not [text for text in said if 'FLT-' in text], 'all in the same way'
    boxes = [tag.bounding_box() for tag in mission.page.locator('#map .mg-tag > span').all()]
    over = [(a, b) for i, a in enumerate(boxes) for b in boxes[i + 1:] if a['x'] < b['x'] + b['width'] and b['x'] < a['x'] + a['width']
            and a['y'] < b['y'] + b['height'] and b['y'] < a['y'] + a['height']]
    assert over == [], 'they are measured, and none is over another'


@pytest.mark.parametrize('width, touch', [(1440, False), (390, True)])
def test_a_bar_shows_the_whole_way_of_its_flight_and_the_oval_where_it_waits(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    page = mission.page
    draw_together(mission)
    ovals = 0
    for i in range(4):
        mission.select_nothing()
        if touch:
            mission.tab('mission')
        name = lines(mission).nth(i).locator('b').inner_text()
        lines(mission).nth(i).click()
        page.wait_for_function('name => document.querySelector(".mg-card-map b")?.textContent.includes(name)', arg=name)
        seen = page.evaluate(SEEN)
        assert outside(seen['frame'], seen['spots'][name]) == [], name
        for oval in page.locator('#map .mg-orbit').all():
            box = oval.bounding_box()
            corners = [(box['x'], box['y']), (box['x'] + box['width'], box['y'] + box['height'])]
            assert outside(seen['frame'], corners) == [], name
            ovals += 1
    assert ovals >= 2                                                  # that of the CAP, and that of the SEAD


def tags(mission):
    return mission.page.locator('#map .mg-tag > span').all_inner_texts()


def names_on(mission):
    """The same without the letter that goes before the name of a flight."""
    return [re.sub(r'^[A-Z] · ', '', text) for text in tags(mission)]


def come_closer(mission):
    """Closer to the base of the players, step by step: from so far that the fighters of the enemy are in view too, a flight only says its
    letter."""
    page = mission.page
    page.wait_for_timeout(400)
    for _ in range(4):
        if page.locator('#map .mg-tag > span', has_text=' · FLT-01').count():
            return
        page.mouse.move(*page.evaluate(SEEN)['spots']['FLT-01'][0])
        page.mouse.wheel(0, -120)
        page.wait_for_timeout(800)
    raise AssertionError('no step brings the names')


def test_the_letter_of_a_flight_is_the_same_everywhere(online):
    mission = online().with_terrain()
    draw_together(mission)
    come_closer(mission)
    letters = {name: letter for letter, name in (text.split(' · ') for text in tags(mission) if ' · FLT-' in text)}
    assert sorted(letters.values()) == ['A', 'B', 'C', 'D']
    assert letters[main_flight(mission)] == 'A'                        # that of the players
    said = [text for text in tags(mission) if len(text) == 1]
    assert said and set(said) <= set('ABCDEFGH') and len(said) == len(set(said)), 'at the start of its way, once'
    for i in range(4):
        line = lines(mission).nth(i)
        assert line.locator('.mg-letter').inner_text() == letters[line.locator('b').inner_text()]
        assert line.get_attribute('aria-label').startswith(f"{line.locator('.mg-letter').inner_text()} · FLT-")
    name, letter = sorted(letters.items())[0]
    row = mission.page.locator('.mg-item', has_text=name).first
    assert row.locator('.mg-letter').inner_text() == letter
    row.click()
    assert mission.page.locator('.mg-card-map .mg-letter').inner_text() == letter
    assert f'{letter} · {name}' in tags(mission)
    mission.edit()
    assert mission.page.locator('.mg-back .mg-letter').inner_text() == letter


def test_one_flight_says_its_points_and_the_route_of_each_other_one_bears_its_name(online):
    mission = online().with_terrain()
    page = mission.page
    draw_together(mission)
    come_closer(mission)
    flights = {lines(mission).nth(i).locator('b').inner_text() for i in range(4)}
    main = main_flight(mission)
    for chosen in (None, *sorted(flights)):
        if chosen:
            lines(mission).filter(has=page.locator('b', has_text=chosen)).click()
            page.wait_for_timeout(100)
        said, talks = names_on(mission), chosen or main
        assert said.count('WP1') <= 1, chosen
        assert all(said.count(name) == 1 for name in flights), (chosen, said)
    page.locator('#btn-display').click()
    page.locator('#dsp-panel [data-routes=active]').click()
    page.keyboard.press('Escape')
    assert not (flights - {talks}) & set(names_on(mission))                # the routes of the others are not drawn: neither are their names


def test_the_timeline_reads_in_each_theme_without_its_colours(online):
    mission = online(390, 844, touch=True).with_terrain()
    page = mission.page
    draw_together(mission)
    mission.tab('mission')
    lines(mission)
    first = page.locator('.mg-time-line.mg-serves').first
    # the role is a sign and words, the hours are words: nothing is only a colour
    assert first.locator('svg').count() == 1 and mission.text('serves.cap', name='FLT-') in first.inner_text()
    assert re.search(r'\d\d:\d\d – \d\d:\d\d', first.inner_text())
    found = {theme: wrong for theme in THEMES if not set_theme(page, theme) and (wrong := page.evaluate(CONTRAST))}
    assert found == {}


def test_the_briefing_gives_the_hours_of_the_timeline(online):
    mission = online().with_terrain()
    page = mission.page
    draw_together(mission, before=players_everywhere)
    said = lines(mission).evaluate_all('list => list.map(e => e.getAttribute("aria-label"))')
    mission.tab('briefing')
    table = page.locator('.mg-briefing section', has=page.get_by_role('heading', name='Qui fait quoi')).locator('.mg-line')
    told = [text.replace('\u00a0', ' ') for text in table.all_inner_texts()]
    # the hour, the frequency that all of them share, then one line for each flight
    assert told[0].startswith('Heure H : ') and told[1].startswith('Fréquence commune : ') and len(told) == len(said) + 2
    # « 05:45 » on the screen, « 5 h 45 » in the briefing
    minutes = lambda text: {int(h) * 60 + int(m or 0) for h, m in re.findall(r'(\d{1,2})(?::|\sh\s?)(\d\d)?', text)}
    for line, label in zip(told[2:], said):
        assert line.split(' : ')[0] == label.split(',')[0].split(' · ')[1]
        assert 2 <= len(minutes(line)) and minutes(line) <= minutes(label), json.dumps([line, label], ensure_ascii=False)


def test_a_flight_that_was_equipped_follows_the_next_draw_and_the_others_with_it(online):
    mission = online().with_terrain()
    page = mission.page
    draw_together(mission)
    package = 'missionGenerator.store.state.meta.generator.summary.package.flights'
    before = {flight['slot']: flight for flight in page.evaluate(package)}
    attack = page.evaluate('missionGenerator.store.state.meta.generator.slots.flight2')
    ways = mission.group(attack)['route']
    mission.run('set_payload', {'groupId': attack, 'fuelShare': 0.5})
    mission.button('order.again').click()
    page.wait_for_function('missionGenerator.store.state.meta.generator.order.seed !== "TIR-1"')
    after = {flight['slot']: flight for flight in page.evaluate(package)}
    assert after.keys() == before.keys() and [f['role'] for f in after.values()] == [f['role'] for f in before.values()]
    now = mission.group(attack)
    assert now['name'] == after['flight2']['name'] and now['route'][-2]['x'] != ways[-2]['x']
    assert min(point['speedKmh'] for point in now['route'][1:]) > 400     # the time that it waits is in no speed


def test_our_troops_are_a_line_of_their_own(online):
    mission = online().with_terrain().draw(genre='support')
    row = mission.page.locator('.mg-panel .mg-item', has_text=mission.text('list.ourTroops'))
    assert row.count() == 1
    row.click()
    ours = mission.group(mission.chosen()['id'])
    assert ours['side'] == 'blue' and ours['meta']['slot'] == 'friends'
    objective = mission.group(mission.page.evaluate('missionGenerator.store.state.meta.objective.group'))
    assert objective['meta']['site'] != ours['meta']['site']
    ours_before = [ours['x'], ours['y']]
    mission.run('move_objects', {'refs': [{'kind': 'group', 'id': objective['id']}], 'byBearingDeg': 90, 'byDistanceM': 100})
    assert [mission.group(ours['id'])[axis] for axis in 'xy'] == ours_before


def test_a_forward_pad_is_ticked_among_the_flights_when_helicopters_fly(online):
    mission = online(390, 844, touch=True).with_terrain()
    mission.start('generate')
    mission.unfold()
    mission.field('order.farp').set_checked(True)
    assert mission.page.evaluate(OVERFLOW) == [] and mission.page.evaluate(SMALL_TARGETS) == []
    mission.button('order.generate').tap()
    mission.page.wait_for_function('missionGenerator.store')
    assert mission.page.evaluate('missionGenerator.store.state.meta.generator.order.players.farp') is True


@pytest.mark.parametrize('width, touch', [(390, True), (1440, False)])
def test_a_forward_pad_or_a_base_one_puts_the_other_out_and_the_line_says_why(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    mission.start('generate')
    mission.unfold()
    pad, base = mission.field('order.farp'), mission.field('order.base.0')
    pad.set_checked(True)
    assert mission.page.get_by_text(mission.text('order.farp.on')).is_visible()
    rayak = base.locator('option', has_text='Rayak').first.get_attribute('value')
    mission.choose('order.base.0', rayak)
    assert not pad.is_checked()
    assert mission.page.get_by_text(mission.text('order.farp.based', list='Vol 1, Rayak')).is_visible()
    assert mission.page.evaluate(OVERFLOW) == []
    pad.set_checked(True)
    assert base.input_value() == '' and pad.is_checked()
    # the base of a plane is nobody's business but its own
    mission.field('order.addFlight').click()
    mission.choose('order.type.1', 'F-4E-45MC')
    mission.choose('order.base.1', rayak)
    mission.unfold()
    assert pad.is_checked() and base.input_value() == ''


def only_akrotiri(mission):
    """A blank mission where our helicopters have one base, in Cyprus: whatever is asked inland is out of their reach."""
    mission.start('blank')
    bases = mission.ask('list_airbases', limit=1000)['airbases']
    ours = next(base['id'] for base in bases if base['name'].startswith('Akrotiri'))
    mission.run('apply_batch', {'label': 'x', 'operations': [
        {'op': 'set_airbase', 'input': {'airbaseId': base['id'], 'side': 'blue' if base['id'] == ours else 'red'}} for base in bases]})


@pytest.mark.parametrize('width, touch', [(390, True), (1440, False)])
def test_too_far_for_helicopters_the_first_thing_said_has_the_pad_in_one_touch(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    page, press = mission.page, lambda button: button.tap() if touch else button.click()
    only_akrotiri(mission)
    if touch:
        mission.tab('mission')
    press(page.locator('[name=generate]:visible'))
    mission.fly(**HIND)
    mission.unfold()
    mission.choose('order.near', 'Palmyra')
    mission.fill('order.seed', 'TIR-2')
    press(mission.button('order.generate'))
    page.wait_for_function('missionGenerator.store.state.meta.generator')
    if touch:
        mission.tab('mission')
    far = page.locator('.mg-far')
    assert re.search(r'FARP avancée tiendrait à \d+ km', far.inner_text()) and page.evaluate(SMALL_TARGETS) == []
    mission.unfold()
    assert 'FARP' not in page.locator('[data-fold="mission.draw"]').inner_text(), 'once is enough'
    before = page.evaluate('missionGenerator.store.state.meta.generator.summary.objective')
    asked = page.evaluate('missionGenerator.store.state.meta.generator.order.seed')
    press(mission.field('draw.placePad'))
    page.wait_for_function('missionGenerator.store.state.meta.generator.order.players.farp')
    assert far.count() == 0
    drawn = page.evaluate('missionGenerator.store.state.meta.generator')
    after = drawn['summary']['objective']
    assert drawn['order']['seed'] == asked and math.dist((after['x'], after['y']), (before['x'], before['y'])) < 5000  # the same draw
    ours = mission.ask('list_objects', kind='group', side='blue', limit=200)['items']
    [flight] = [mission.group(item['id']) for item in ours if item['category'] == 'helicopter']
    assert flight['route'][0]['padUnitId']
    press(mission.in_panel('list.changeOrder'))
    mission.unfold()
    assert mission.field('order.farp').is_checked()


def test_the_flights_are_a_line_each_once_there_are_several_and_the_one_that_is_added_is_open(online):
    mission = online(390, 844, touch=True).with_terrain()
    page = mission.page
    mission.start('generate')
    rows = page.locator('[data-fold^="order.flight."]:not([data-fold$=".base"])')
    opened = lambda: rows.locator('> .ui-fa-box .ui-fold-head').evaluate_all(
        "list => list.map(head => head.getAttribute('aria-expanded') === 'true')")
    assert opened() == [True]                                         # one alone is there to be filled in
    mission.field('order.support.0.cap').tap()
    for aircraft in ('A-10A', 'UH-1H', 'F-4E-45MC'):
        mission.field('order.addFlight').tap()
        page.locator('.mg-panel [name^="order.type."]').last.evaluate(
            "(list, value) => { list.value = value; list.dispatchEvent(new Event('change', { bubbles: true })); }", aircraft)
    mission.fold('order.flight.1')
    mission.fold('order.flight.2')
    assert opened() == [False] * 3 + [True] and rows.count() == 4
    titles = rows.locator('> .ui-fa-box .mg-section-title').all_inner_texts()
    assert titles == [mission.text('order.flight', index=i) for i in (1, 2, 3, 4)], 'all of the same rank'
    first, third, panel = rows.first.bounding_box(), rows.nth(2).bounding_box(), page.locator('.mg-panel').bounding_box()
    assert third['y'] + third['height'] - first['y'] < panel['height'] / 2                     # all of them at a glance
    # the ones after a flight that goes take its place, and stay as they were; its support goes with it
    mission.fold('order.flight.0')
    page.locator('[name="order.removeFlight.0"]').tap()
    assert opened() == [False] * 2 + [True] and 'F-4E' in rows.last.locator('.ui-sum').first.inner_text()
    line = mission.summary('order.players')
    assert mission.text('order.with.cap') not in line and line.count(mission.text('order.with.nobody')) == 3
    # nobody at all is an order too: the flight leads make theirs in Mission Plan
    for _ in range(3):
        head = rows.first.locator('> .ui-fa-box .ui-fold-head')
        if head.get_attribute('aria-expanded') == 'false':
            head.tap()
        page.locator('.mg-panel [name="order.removeFlight.0"]').tap()
    assert rows.count() == 0 and mission.field('order.expected').is_visible() and mission.field('order.addFlight').is_visible()
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []


@pytest.mark.parametrize('width, touch', [(390, True), (1440, False)])
def test_who_keeps_the_sky_ticks_the_enemy_fighters_and_the_box_is_obeyed(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    page = mission.page
    mission.start('generate')
    mission.unfold()
    box = mission.field('order.fighters')
    said = lambda key, who='cap': page.locator('.mg-panel').get_by_text(mission.text(key, who=mission.text(f'order.foes.{who}')))
    assert not box.is_checked() and said('order.foes').count() == 0
    mission.field('order.support.0.cap').click()
    assert box.is_checked() and said('order.foes').is_visible()
    box.uncheck()
    assert said('order.foes.none').count() == 2                        # beside the flights, and under the box
    assert page.evaluate(OVERFLOW) == []
    mission.fill('order.seed', 'TIR-1')
    mission.button('order.generate').click()
    page.wait_for_function('missionGenerator.store')
    roles = """missionGenerator.store.run('list_objects', { kind: 'group', side: 'red', limit: 200 }, 'x').items
      .map(({ id }) => missionGenerator.store.run('get_object', { ref: { kind: 'group', id } }, 'x').object.meta?.role)"""
    assert 'patrol' in page.evaluate(roles) and 'fighters' not in page.evaluate(roles)
    if touch:
        mission.tab('mission')
    mission.unfold()
    mission.button('list.changeOrder').click()
    mission.unfold()
    assert not box.is_checked()
    mission.field('order.addOther').click()
    assert not box.is_checked()
    mission.choose('order.role.2', 'escort')
    assert box.is_checked()


@pytest.mark.parametrize('width, touch', [(390, True), (1440, False)])
def test_easier_or_harder_is_the_same_draw_with_less_or_more_to_face(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain().draw('TIR-1')
    page = mission.page
    if touch:
        mission.tab('mission')
    mission.fold('mission.draw')
    press = lambda button: button.tap() if touch else button.click()
    drawn = lambda: page.evaluate("""(({ order, summary }) => [order.seed, order.difficulty, summary.budget])(
      missionGenerator.store.state.meta.generator)""")
    first = drawn()
    assert first[:2] == ['TIR-1', 'normal'] and page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    press(mission.button('list.harder'))
    seed, level, budget = drawn()
    assert (seed, level) == ('TIR-1', 'hard') and budget > first[2] and mission.button('list.harder').is_disabled()
    press(page.locator('#toast').get_by_role('button', name=mission.text('undo'), exact=True))
    assert drawn() == first
    press(mission.button('list.easier'))
    seed, level, budget = drawn()
    assert (seed, level) == ('TIR-1', 'easy') and budget < first[2] and mission.button('list.easier').is_disabled()


@pytest.mark.parametrize('width, touch', [(390, True), (1440, False)])
def test_another_draw_says_what_it_changed_and_the_sentences_to_look_at_and_goes_back_in_one_touch(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain().draw('TIR-1')
    page = mission.page
    if touch:
        mission.tab('mission')
    threat = next(item['id'] for item in mission.ask('list_objects', kind='group', side='red', limit=200)['items']
                  if (group := mission.group(item['id']))['category'] == 'vehicle' and group['meta']['slot'] != 'objective')
    mission.run('add_trigger', {'recipe': 'threatSwitchedOff', 'values': {'menuText': 'Couper', 'groupId': threat, 'side': 'blue'}})
    page.evaluate('void (window.before = missionGenerator.store.state)')
    page.evaluate('void (Math.random = () => 0.3)')                   # the same next seed every time
    again, finish = mission.button('order.again'), page.locator('.mg-foot .mg-primary')
    [left, right] = [button.bounding_box() for button in (again, finish)]
    assert right['x'] - left['x'] - left['width'] >= 24                # nobody touches one for the other
    again.tap() if touch else again.click()
    toast = page.locator('#toast')
    said = toast.text_content()
    assert mission.text('order.newObjective', objective='')[:14] in said and mission.text('order.sentences.gone.one', list='')[:40] in said
    undo = toast.get_by_role('button', name=mission.text('undo'), exact=True)
    undo.tap() if touch else undo.click()
    assert page.evaluate('missionGenerator.store.state === before')
