"""Several flights that work together: the sets that fill the cards, the hours of each on the timeline, and the same in the briefing."""
import json
import re

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from user import draw_together


def cards(mission):
    """What the cards ask for: « 4 Mi-24P », « 2 Mirage-F1CE cap »."""
    found = []
    for i in range(mission.page.locator('.mg-panel [name^="order.type."]').count()):
        count, name, role = (mission.field(f'order.{what}.{i}').input_value() for what in ('count', 'type', 'role'))
        found.append(f'{count} {name} {role}'.strip())
    return found


def pressed(mission):
    names = mission.page.locator('.mg-presets [aria-pressed=true]').evaluate_all('list => list.map(({ name }) => name)')
    return [name.removeprefix('order.compose.') for name in names]


def test_helicopters_alone_are_what_a_draw_gives_when_nothing_was_touched(online):
    mission = online().with_terrain()
    mission.start('generate')
    mission.button('order.generate').click()
    mission.page.wait_for_function('missionGenerator.store')
    assert mission.page.evaluate('missionGenerator.store.state.meta.generator.order.players.flights') == [{'type': 'Mi-24P', 'count': 4}]
    mission.unfold()
    assert mission.page.locator('.mg-timeline').count() == 0          # a flight alone has nobody to wait for


@pytest.mark.parametrize('width, touch, language', [(390, True, 'fr'), (1024, True, 'en'), (1440, False, 'fr')])
def test_a_set_fills_the_cards_and_they_can_still_be_changed(online, width, touch, language):
    mission = online(width, 844, touch=touch, language=language).with_terrain()
    page = mission.page
    mission.start('generate')
    mission.unfold()
    assert pressed(mission) == ['alone'] and cards(mission) == ['4 Mi-24P']
    full = mission.field('order.compose.full')
    full.tap() if touch else full.click()
    western = ['4 Mi-24P', '2 F-4E-45MC strike', '2 Mirage-F1CE cap', '2 F-4E-45MC sead']
    assert pressed(mission) == ['full'] and cards(mission) == western
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    mission.field('order.side=red').click()                           # what the East flew that year, which had nothing for SEAD
    assert pressed(mission) == ['full'] and cards(mission) == ['4 Mi-24P', '2 Su-25 strike', '2 MiG-21Bis cap']
    assert mission.text('order.compose.missing.red', role='SEAD', year=1990) in full.inner_text()
    mission.field('order.period=modern').click()
    assert cards(mission) == ['4 Mi-24P', '2 Su-25 strike', '2 MiG-29S cap', '2 Su-25T sead']
    mission.fill('order.count.1', 4)
    assert pressed(mission) == []
    mission.field('order.side=blue').click()                          # the cards that somebody changed are his
    assert cards(mission) == ['4 Mi-24P', '4 Su-25 strike', '2 MiG-29S cap', '2 Su-25T sead']


def lines(mission):
    return mission.page.locator('.mg-time-line')


@pytest.mark.parametrize('width, way', [(390, 'finger'), (1024, 'finger'), (1024, 'mouse'), (1440, 'keyboard')])
def test_the_timeline_fits_the_screen_and_a_bar_chooses_its_flight(online, width, way):
    mission = online(width, 844, touch=way == 'finger').with_terrain()
    page = mission.page
    draw_together(mission)
    if width < 1024:
        mission.tab('mission')
    team = page.evaluate('missionGenerator.store.state.meta.generator.summary.package')
    arriving = [flight['name'] for flight in sorted(team['flights'], key=lambda flight: flight['onStationS'])]
    assert lines(mission).locator('b').all_inner_texts() == arriving and len(arriving) == 4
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


def test_the_timeline_reads_in_each_theme_without_its_colours(online):
    mission = online(390, 844, touch=True).with_terrain()
    page = mission.page
    draw_together(mission)
    mission.tab('mission')
    first = lines(mission).nth(0)
    # the role is a sign and a word, the hours are words: nothing is only a colour
    assert first.locator('svg').count() == 1 and mission.text('order.role.cap.short') in first.inner_text()
    assert re.search(r'\d\d:\d\d – \d\d:\d\d', first.inner_text())
    found = {theme: wrong for theme in THEMES if not set_theme(page, theme) and (wrong := page.evaluate(CONTRAST))}
    assert found == {}


def test_the_briefing_gives_the_hours_of_the_timeline(online):
    mission = online().with_terrain()
    page = mission.page
    draw_together(mission)
    said = lines(mission).evaluate_all('list => list.map(e => e.getAttribute("aria-label"))')
    mission.tab('briefing')
    table = page.locator('.mg-briefing section', has=page.get_by_role('heading', name='Qui fait quoi')).locator('.mg-line')
    told = [text.replace('\u00a0', ' ') for text in table.all_inner_texts()]
    # the hour, the frequency that all of them share, then one line for each flight
    assert told[0].startswith('Heure H : ') and told[1].startswith('Fréquence commune : ') and len(told) == len(said) + 2
    # « 05:45 » on the screen, « 5 h 45 » in the briefing
    minutes = lambda text: {int(h) * 60 + int(m or 0) for h, m in re.findall(r'(\d{1,2})(?::|\sh\s?)(\d\d)?', text)}
    for line, label in zip(told[2:], said):
        assert line.split(' : ')[0] == label.split(',')[0]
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
