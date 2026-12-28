"""« Remettre à la mission »: each file goes once, nothing is replaced or given away without a question, each refusal is on its line."""
import json
import re
import zipfile

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from fake_ready_room import ASKED, EVENT, HERE, PLACE, days_from_now
from test_ready_room import ATTACHED, arrived, event_of, line, opened_again
from test_open_and_keep import wait_kept

OTHER = '11111111-2222-4333-8444-555555555555'


def texts(locator):
    return [text.replace('\xa0', ' ') for text in locator.all_inner_texts()]


def drawn(in_ready_room, intel='known', **given):
    """A mission made for the session, with what the players see of the enemy."""
    mission, room = in_ready_room(**given)
    arrived(mission)
    mission.with_terrain().draw()
    mission.page.evaluate('intel => missionGenerator.setWork({ intel })', intel)
    return mission, room


def open_hand_in(mission):
    page = mission.page
    page.locator('.mg-foot .mg-primary').click()
    page.locator('.mg-window').get_by_role('button', name=re.compile(re.escape(mission.texts['output.handIn.title']))).click()
    page.locator('.mg-hand-in').wait_for()
    return page.locator('.mg-hand-in')


def go(mission):
    mission.page.locator('[name="handIn.go"]').click()


def ticked(window):
    boxes = window.locator('.mg-tick input')
    boxes.first.wait_for()
    return {box.get_attribute('name'): box.is_checked() for box in boxes.all()}


def posted(room):
    return [asked.replace(PLACE, '') for asked in room.asked() if not asked.startswith('GET')]


ALL = ['handIn.work', 'handIn.package.0', 'handIn.layers']


@pytest.mark.parametrize('intel', ['known', 'none'])
def test_the_files_of_the_players_go_to_the_session(in_ready_room, intel):
    mission, room = drawn(in_ready_room, intel)
    window = open_hand_in(mission)
    assert ticked(window) == dict.fromkeys(ALL, True)
    go(mission)
    window.get_by_text(mission.texts['handIn.done.other'].replace('{n}', '3')).wait_for()
    flight = next(one['name'] for one in mission.ask('list_objects', kind='group', limit=200)['items'] if one['category'] == 'helicopter')
    assert [(one['kind'], one['nom']) for one in room.deposits] == [
        ('travail', 'Fulda, deuxième soir'), ('paquet', flight), ('calque', 'Objectif et menaces')]
    formats = [json.loads(one['content'])['format'] for one in room.deposits]
    assert formats == ['dcs-mission-plan-work-v1', 'dcs-flight-package-v2', 'dcs-layers-v1']
    assert all('Pilote' not in one['content'].decode('utf-8') for one in room.deposits), 'who is coming is in no file'
    assert mission.page.locator('[name="handIn.go"]').is_disabled()
    with mission.page.context.expect_page() as opened:
        window.locator('[name="handIn.open"]').click()
    assert opened.value.url.endswith('/outils/mission-plan/?partage=' + room.deposits[0]['id'])


def test_what_was_given_already_is_named_and_only_replaced_after_a_question(in_ready_room):
    mission, room = drawn(in_ready_room)
    page = mission.page
    for kind, name in (('travail', 'Un autre nom'), ('calque', 'Objectif et menaces'), ('calque', 'À quelqu’un d’autre')):
        room.deposit(kind, name, mine='quelqu’un' not in name)
    window = open_hand_in(mission)
    ticked(window)
    assert [text for text in texts(window.locator('.mg-tick small'))] == [
        'Remplacera « Un autre nom », du 2 janvier', 'Remplacera « Objectif et menaces », du 2 janvier']
    go(mission)
    page.locator('#ui-confirm-text').wait_for()
    assert page.locator('#ui-confirm-text').inner_text().replace('\xa0', ' ').split('\n') == [
        'Le travail Mission Plan : « Un autre nom », du 2 janvier', 'Les calques : « Objectif et menaces », du 2 janvier']
    page.locator('#ui-confirm-cancel').click()
    assert posted(room) == [] and ticked(window) == dict.fromkeys(ALL, True)
    go(mission)
    page.locator('#ui-confirm-ok').click()
    window.locator('[name="handIn.open"]').wait_for()
    page.wait_for_function('document.querySelectorAll(".mg-given").length === 3')
    assert [asked.split('?')[0].split('/')[0] for asked in posted(room)] == ['POST ', 'POST ', 'PUT ']
    assert len(room.deposits) == 4, 'nothing is there twice'


def test_only_what_is_ticked_goes(in_ready_room):
    mission, room = drawn(in_ready_room)
    window = open_hand_in(mission)
    window.locator('[name="handIn.work"]').uncheck()
    window.locator('[name="handIn.layers"]').uncheck()
    go(mission)
    window.locator('.mg-given').wait_for()
    assert [one['kind'] for one in room.deposits] == ['paquet']
    assert ticked(window) == {'handIn.work': False, 'handIn.layers': False}


def test_the_exact_positions_go_only_after_a_question_that_says_who_will_read_them(in_ready_room):
    mission, room = drawn(in_ready_room, 'exact')
    page, window = mission.page, open_hand_in(mission)
    assert ticked(window) == dict.fromkeys(ALL, False)
    assert page.locator('[name="handIn.go"]').is_disabled()
    window.locator('[name="handIn.layers"]').check()
    go(mission)
    said = page.locator('#ui-confirm-text')
    said.wait_for()
    assert 'Aujourd’hui : Pilote 3 et Pilote 2 (peut-être).' in said.inner_text().replace('\xa0', ' ')
    page.locator('#ui-confirm-cancel').click()
    assert posted(room) == []
    go(mission)
    page.locator('#ui-confirm-ok').click()
    window.locator('.mg-given').wait_for()
    assert [one['kind'] for one in room.deposits] == ['calque']


def test_a_text_that_names_what_the_level_hides_is_said_before_it_goes(in_ready_room):
    mission, _ = drawn(in_ready_room, 'none')
    hidden = next(one['name'] for one in mission.ask('list_objects', kind='group', limit=200)['items'] if one['side'] == 'red')
    mission.run('set_briefing', {'title': f'Chasse à {hidden}'})
    window = open_hand_in(mission)
    ticked(window)
    assert hidden in window.locator('.mg-warnings').inner_text()


def test_who_is_not_coming_is_told_before(in_ready_room):
    mission, room = drawn(in_ready_room, peut_deposer=False)
    window = open_hand_in(mission)
    window.get_by_text(mission.texts['handIn.notComing']).wait_for()
    assert window.locator('.mg-tick').count() == 0 and mission.page.locator('[name="handIn.go"]').is_disabled()
    assert room.asked('/depots') == []


@pytest.mark.parametrize('status, why, stops', [(401, 'event.why.signedOut', True), (403, 'handIn.why.forbidden', True),
                                                (404, 'handIn.why.gone', True), (409, 'handIn.why.full', False),
                                                (413, 'handIn.why.tooBig', False), (422, 'handIn.why.refused', False),
                                                (500, 'event.why.other', False), (0, 'event.why.offline', True)])
def test_a_refusal_is_said_on_the_line_of_the_file_and_it_can_be_given_again(in_ready_room, status, why, stops):
    mission, room = drawn(in_ready_room, fails={})
    window = open_hand_in(mission)
    ticked(window)
    room.fails['POST'] = status
    go(mission)
    refusals = window.locator('.mg-refusal')
    refusals.nth(0 if stops else 2).wait_for()
    assert set(texts(refusals)) == {mission.texts[why].replace('\xa0', ' ')} and refusals.count() == (1 if stops else 3)
    assert len(posted(room)) == (1 if stops else 3) and ticked(window) == dict.fromkeys(ALL, True)
    room.fails.clear()
    go(mission)
    mission.page.wait_for_function('document.querySelectorAll(".mg-given").length === 3')
    assert len(room.deposits) == 3


def test_the_mission_may_be_gone_when_the_window_opens(in_ready_room):
    mission, room = drawn(in_ready_room, fails={})
    room.fails['contexte'] = 404
    window = open_hand_in(mission)
    window.get_by_text(mission.texts['event.why.gone']).wait_for()
    assert mission.page.locator('[name="handIn.go"]').is_disabled()
    room.fails.clear()
    window.locator('[name="event.again"]').click()
    assert ticked(window) == dict.fromkeys(ALL, True)


def test_thirty_packages_and_layers_are_all_that_a_mission_takes(in_ready_room):
    mission, room = drawn(in_ready_room, fails={})
    for number in range(29):
        room.deposit('paquet', f'Autre {number}', mine=False)
    window = open_hand_in(mission)
    ticked(window)
    go(mission)
    window.locator('.mg-refusal').wait_for()
    assert window.locator('.mg-given').count() == 2 and list(ticked(window)) == ['handIn.layers']


def test_two_tabs_do_not_replace_the_work_of_each_other_without_a_question(in_ready_room):
    mission, room = drawn(in_ready_room)
    wait_kept(mission.page, 'Fulda, deuxième soir')
    other = mission.another_tab(HERE + ASKED)
    other.page.locator('[name="arrival.resume"]').click()
    other.page.wait_for_function('missionGenerator.store')
    windows = [open_hand_in(tab) for tab in (mission, other)]
    assert [ticked(window) for window in windows] == [dict.fromkeys(ALL, True)] * 2
    assert windows[1].locator('.mg-tick small').count() == 0     # nothing was there when it opened
    go(mission)
    mission.page.wait_for_function('document.querySelectorAll(".mg-given").length === 3')
    given = len(posted(room))
    go(other)
    other.page.locator('#ui-confirm-text').wait_for()
    assert len(posted(room)) == given
    other.page.locator('#ui-confirm-ok').click()
    other.page.wait_for_function('document.querySelectorAll(".mg-given").length === 3')
    assert len(room.deposits) == 3


def test_the_miz_is_only_offered_as_a_file_until_the_ready_room_takes_it(in_ready_room):
    mission, room = drawn(in_ready_room)
    window = open_hand_in(mission)
    assert 'handIn.miz' not in ticked(window)
    with mission.page.expect_download() as download:
        window.locator('[name="handIn.miz"]').click()
    assert download.value.suggested_filename == 'Fulda, deuxième soir.miz' and posted(room) == []


def test_a_ready_room_that_takes_the_miz_gets_the_very_file(in_ready_room, tmp_path):
    mission, room = drawn(in_ready_room, peut_deposer_mission=True)
    window = open_hand_in(mission)
    assert ticked(window) == {**dict.fromkeys(ALL, True), 'handIn.miz': False}
    for name in ALL:
        window.locator(f'[name="{name}"]').uncheck()
    window.locator('[name="handIn.miz"]').check()
    go(mission)
    window.locator('.mg-given').wait_for()
    [given] = room.deposits
    assert given['kind'] == 'mission'
    path = tmp_path / 'given.miz'
    path.write_bytes(given['content'])
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None and json.loads(archive.read('mission_generator.json'))['event'] == ATTACHED


def test_a_work_that_is_for_nothing_chooses_its_session_among_those_to_come(in_ready_room):
    mission, room = in_ready_room('')
    def planned(title, days, state='present', id=OTHER):
        day = days_from_now(days)
        return {'event_id': id, 'occ_date': day.date().isoformat(), 'start_at_utc': day.isoformat(), 'title': title, 'type': 'mission',
                'map_name': 'Syria', 'my_state': state}
    room.events = [planned('Dans trois jours', 3, id=EVENT), planned('Demain', 1), planned('Peut-être', 2, 'maybe'),
                   planned('Sans moi', 2, None)]
    mission.with_terrain().draw()
    assert line(mission).inner_text() == '' and room.asked('/api/') == []
    window = open_hand_in(mission)
    window.get_by_text(mission.texts['handIn.noEvent']).wait_for()
    window.locator('[name="event.other"]').click()
    cards = mission.page.locator('.mg-window').last.locator('.mg-card b')
    cards.first.wait_for()
    assert cards.all_inner_texts() == ['Demain', 'Dans trois jours']
    # the false Ready Room only knows of the day of the contract
    room.events[0]['occ_date'] = '2027-01-06'
    mission.page.keyboard.press('Escape')
    window.locator('[name="event.other"]').click()
    cards.nth(1).click()
    assert ticked(window) == dict.fromkeys(ALL, True)
    attached = event_of(mission)
    assert (attached['event_id'], attached['occ_date'], attached['titre']) == (EVENT, '2027-01-06', 'Dans trois jours')
    go(mission)
    mission.page.wait_for_function('document.querySelectorAll(".mg-given").length === 3')


# ---- what the squadrons lend

def test_a_flight_of_players_takes_the_callsign_and_the_liveries_of_a_squadron(in_ready_room):
    mission, _ = drawn(in_ready_room)
    page = mission.page
    flight = next(one for one in mission.ask('list_objects', kind='group', limit=200)['items'] if one['category'] == 'helicopter')
    mission.select('group', flight['id'])
    mission.edit()
    mission.tab('mission')
    mission.unfold()
    liveries = mission.options('livery')
    assert liveries['De ton escadre'] == {'USSR Air Force': 'AF USSR', 'Exemple rouge': 'Exemple rouge'}
    assert sum('AF USSR' in group.values() for group in liveries.values()) == 1
    mission.choose('livery', 'Exemple rouge')
    assert {unit['livery'] for unit in mission.group(flight['id'])['units']} == {'Exemple rouge'}
    page.locator('[name="wing.Exemple 1"]').click()
    assert mission.group(flight['id'])['name'] == 'Exemple 1'
    assert page.locator('[name^="wing."]').count() == 0


# ---- the looks

LONG = 'Une très longue soirée au titre interminable, avec tout ce que l’escadre a voulu y mettre, jusqu’au bout des cent vingt'
CROWD = [{'nom': f'Pilote au nom assez long {i}', 'etat': 'present' if i < 9 else 'maybe', 'moi': i == 0,
          'escadrille': {'designation': 'ALPHA-1', 'callsign': 'Exemple'}, 'types': ['Mi-24P', 'Mi-8MT']} for i in range(16)]


def screens(mission, room):
    """What a planned session brings to the screen, one after the other."""
    page = mission.page
    yield 'home'
    page.locator('[name="event.details"]').click()
    yield 'details'
    page.keyboard.press('Escape')
    mission.with_terrain().draw()
    mission.run('set_event', {'event': None})
    mission.run('set_briefing', {'title': LONG})
    wait_kept(page, LONG)
    room.deposit('travail', LONG)
    opened_again(mission, HERE + ASKED)
    page.locator('.mg-window').wait_for()
    yield 'arrival'
    page.keyboard.press('Escape')
    yield 'waiting'
    page.locator('[name="event.attach"]').click()
    page.evaluate("missionGenerator.setWork({ intel: 'exact' })")
    ticked(open_hand_in(mission))
    yield 'exact'
    page.locator('[name="handIn.work"]').check()
    room.fails['POST'] = 413
    go(mission)
    page.locator('#ui-confirm-ok').click()
    page.locator('#ui-confirm-ok').click()
    page.locator('.mg-hand-in .mg-refusal').first.wait_for()
    yield 'refused'
    room.fails['contexte'] = 401
    go(mission)
    page.locator('.mg-hand-in [name="event.again"]').wait_for()
    yield 'signed out'


@pytest.mark.parametrize('width, language', [(390, 'fr'), (1024, 'en'), (1440, 'fr')])
def test_nothing_overflows_and_every_text_is_readable(in_ready_room, width, language):
    phone = width < 768
    screen = {'width': width, 'height': 844 if phone else 900, 'language': language, 'touch': phone}
    mission, room = in_ready_room(fails={}, screen=screen, titre=LONG, inscrits=CROWD, peut_deposer_mission=True)
    line(mission).locator('button').first.wait_for()
    wrong = {}                                                    # what is wrong, and where it was seen
    for shown in screens(mission, room):
        for theme in THEMES:
            set_theme(mission.page, theme)
            for found in mission.page.evaluate(OVERFLOW) + mission.page.evaluate(CONTRAST):
                wrong.setdefault(found, []).append(f'{theme}, {shown}')
        if phone:
            for found in mission.page.evaluate(SMALL_TARGETS):
                wrong.setdefault(f'small: {found}', []).append(shown)
    assert not wrong, '\n'.join(f'{found}: {len(places)} times, first in {places[0]}' for found, places in wrong.items())
