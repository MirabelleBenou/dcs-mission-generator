"""Coming from a planned session of a Ready Room: only what is empty is filled, nothing is lost, and every refusal is a sentence."""
import re

import pytest

from fake_ready_room import ASKED, DAY, EVENT, HERE, PLACE
from test_open_and_keep import contents, give, wait_kept
from user import open_miz

ATTACHED = {'event_id': EVENT, 'occ_date': DAY, 'titre': 'Fulda, deuxième soir', 'debut': '2027-01-06T20:00:00+00:00'}
CONTEXT = f'GET {PLACE}/contexte'
STATE = 'missionGenerator.store?.state'
HOSTILE = '<img src=x onerror="window.pwned = 1">'


def line(mission):
    return mission.page.locator('.mg-event')


def arrived(mission):
    """The line once the Ready Room has answered."""
    line(mission).locator('button').first.wait_for()
    return line(mission).inner_text().replace('\xa0', ' ')


def event_of(mission):
    return mission.page.evaluate(f'{STATE}?.meta.event ?? null')


def title_of(mission):
    return mission.ask('describe_mission')['mission']['title']


def opened_again(mission, address):
    mission.page.goto(address)
    mission.page.wait_for_function('window.missionGenerator')


@pytest.mark.parametrize('served', [False, True])
def test_outside_a_ready_room_nothing_is_asked_and_nothing_is_said(online, server, served):
    asked = []
    address = (server + 'dcs_mission_generator.html' + ASKED) if served else None
    mission = online(address=address, serve=lambda context: context.on('request', lambda request: asked.append(request.url)))
    page = mission.page
    if not served:
        opened_again(mission, page.url + ASKED)
    assert page.url.endswith(ASKED)                               # it is not ours to read
    mission.with_terrain().draw()
    page.locator('.mg-foot .mg-primary').click()
    page.locator('.mg-window').wait_for()
    assert page.locator('.mg-event').count() == 0 and page.get_by_text(mission.texts['output.handIn.title']).count() == 0
    assert page.locator('[name^="wing."]').count() == 0
    assert [url for url in asked if '/api/' in url or 'wing-config' in url or 'rr.test' in url] == []


def test_the_mission_takes_from_its_session_what_it_does_not_say_yet(in_ready_room):
    mission, room = in_ready_room('?lang=x&' + ASKED[1:] + '#rp')
    page, said = mission.page, arrived(mission)
    assert said.startswith('Pour mercredi 6 janvier, 21 h Fulda, deuxième soir')
    assert 'le nom, la carte (Syrie), 120 min et 2 places' in said
    assert page.url == HERE + '?lang=x#rp'
    assert room.asked() == ['GET /outils/wing-config.json', CONTEXT]
    mission.with_terrain().start('generate')
    mission.unfold()
    assert mission.field('order.session=120').get_attribute('aria-checked') == 'true'
    # one pilot has ticked a Mi-24P, the other has nothing but a squadron that flies it; the « maybe » is said, and not counted
    assert [mission.field(name).input_value() for name in ('order.type.0', 'order.count.0')] == ['Mi-24P', '2']
    assert mission.field('order.type.1').count() == 0
    assert '1 « peut-être » n’est pas compté' in page.locator('.mg-panel').inner_text().replace('\xa0', ' ')
    mission.button('order.generate').click()
    page.wait_for_function('missionGenerator.store')
    assert event_of(mission) == ATTACHED and title_of(mission) == 'Fulda, deuxième soir'
    assert page.evaluate(f'{STATE}.meta.generator.order.sessionMin') == 120
    assert mission.ask('describe_mission')['mission']['date'].startswith('1986'), 'the day of the session is not that of the mission'
    assert 'Pilote' not in page.evaluate(f'JSON.stringify({STATE}.meta)'), 'nobody is named in the mission'


def test_an_empty_map_starts_for_the_session_as_well(in_ready_room):
    mission, _ = in_ready_room()
    arrived(mission)
    mission.start('blank')
    assert event_of(mission) == ATTACHED and title_of(mission) == 'Fulda, deuxième soir'
    assert not mission.page.evaluate('missionGenerator.store.canUndo')


def test_reloading_prepares_nothing_twice_and_the_work_remembers_what_it_is_for(in_ready_room):
    mission, room = in_ready_room()
    page = mission.page
    arrived(mission)
    page.reload()
    page.wait_for_function('window.missionGenerator')
    page.wait_for_timeout(300)
    assert line(mission).inner_text() == '' and len(room.asked('contexte')) == 1
    opened_again(mission, HERE + ASKED)
    arrived(mission)
    mission.with_terrain().draw()
    wait_kept(page, 'Fulda, deuxième soir')
    room.said['inscrits'] = []
    page.reload()
    page.wait_for_function('window.missionGenerator?.store')
    assert arrived(mission).startswith('Pour mercredi 6 janvier, 21 h')
    page.locator('[name="event.details"]').click()
    assert page.locator('.mg-pilots li').count() == 0             # who is coming is read again, never kept


def test_what_the_user_has_filled_in_stays(in_ready_room):
    mission, room = in_ready_room(fails={'contexte': 0})
    page = mission.page
    arrived(mission)
    mission.start('generate')
    mission.unfold()
    mission.field('order.session=60').click()
    room.fails.clear()
    page.locator('[name="event.again"]').click()
    page.locator('[name="event.details"]').wait_for()
    assert mission.field('order.session=60').get_attribute('aria-checked') == 'true'
    assert mission.field('order.count.0').input_value() == '2', 'what nobody had filled in is'


def test_a_map_without_a_terrain_is_said_and_no_other_is_taken(in_ready_room):
    mission, _ = in_ready_room(theatre='GermanyCW', map_name='Germany (Cold War)')
    page = mission.page
    assert 'ne sait pas encore générer sur sa carte' in arrived(mission)
    assert 'la carte (' not in arrived(mission)
    mission.start('blank')
    assert page.evaluate('missionGenerator.store') is None
    mission.edit()
    assert page.evaluate('missionGenerator.store') is None        # the edit mode starts from an empty map as well
    mission.start('generate')
    assert mission.button('order.generate').is_disabled()
    page.locator('[name="event.details"]').click()
    page.locator('[name="event.leave"]').click()
    assert line(mission).inner_text() == ''
    mission.with_terrain()
    assert mission.button('order.generate').is_enabled()


@pytest.mark.parametrize('status, code, again', [(401, 'signedOut', True), (403, 'forbidden', False), (404, 'gone', False),
                                                 (500, 'other', True), (0, 'offline', True)])
def test_a_refusal_is_one_sentence_and_the_page_opens_as_usual(in_ready_room, status, code, again):
    mission, room = in_ready_room(fails={'contexte': status})
    page = mission.page
    assert mission.texts[f'event.why.{code}'].replace('\xa0', ' ') in arrived(mission)
    assert page.url == HERE
    assert (page.locator('[name="event.again"]').count() == 1) == again
    mission.start('blank')
    assert event_of(mission) is None and line(mission).inner_text() == ''


def test_a_page_in_the_place_of_the_answer_is_a_refusal_like_another(in_ready_room):
    mission, _ = in_ready_room(format='dcs-mission-context-v2')
    assert mission.texts['event.why.other'].replace('\xa0', ' ') in arrived(mission)


def test_a_session_that_cannot_be_is_not_asked_for(in_ready_room):
    mission, room = in_ready_room('?event=../../me&occ=demain')
    assert mission.texts['event.why.gone'].replace('\xa0', ' ') in arrived(mission)
    assert room.asked('/api/') == [] and mission.page.url == HERE
    mission.page.locator('[name="event.close"]').click()
    assert line(mission).inner_text() == ''


def test_the_squadrons_may_not_answer(in_ready_room):
    mission, _ = in_ready_room(fails={'wing-config.json': 401})
    assert '1 place' in arrived(mission)                          # the pilot whose aircraft only his squadron said has none


# ---- something in progress

@pytest.fixture
def at_work(in_ready_room):
    """A mission in progress, and the page opened again for a session."""
    def run(title='À moi', **said):
        mission, room = in_ready_room('', **said)
        mission.with_terrain().draw()
        mission.run('set_briefing', {'title': title})
        wait_kept(mission.page, title)
        mission.page.evaluate('sessionStorage.setItem("before", JSON.stringify([missionGenerator.work.id]))')
        opened_again(mission, HERE + ASKED)
        mission.page.locator('.mg-window').wait_for()
        return mission, room
    return run


def is_the_same_work(mission):
    return mission.page.evaluate('JSON.parse(sessionStorage.getItem("before"))[0] === missionGenerator.work?.id')


def test_a_work_in_progress_is_kept_for_the_session_in_one_step(at_work):
    mission, _ = at_work()
    page = mission.page
    assert event_of(mission) is None
    page.locator('[name="arrival.attach"]').click()
    assert is_the_same_work(mission) and title_of(mission) == 'À moi', 'its name was not empty'
    assert event_of(mission) == ATTACHED and arrived(mission).startswith('Pour mercredi')
    undo, redo = [page.locator('.mg-commands .mg-button').nth(i) for i in (1, 2)]
    undo.click()
    assert event_of(mission) is None and line(mission).inner_text() == ''
    redo.click()
    assert event_of(mission) == ATTACHED and arrived(mission).startswith('Pour mercredi')


def test_nothing_changes_when_the_question_is_closed_and_the_line_keeps_it(at_work):
    mission, _ = at_work()
    page = mission.page
    page.keyboard.press('Escape')
    assert is_the_same_work(mission) and event_of(mission) is None and not page.evaluate('missionGenerator.store.canUndo')
    page.locator('[name="event.attach"]').click()
    assert event_of(mission) == ATTACHED


@pytest.mark.parametrize('saved', [True, False])
def test_a_new_work_offers_to_save_the_other_which_stays_on_the_device(at_work, saved):
    mission, _ = at_work()
    page = mission.page
    page.locator('[name="arrival.new"]').click()
    if saved:
        with page.expect_download() as download:
            page.locator('[name="arrival.save"]').click()
        assert download.value.suggested_filename == 'À moi.miz'
    else:
        page.locator('[name="arrival.noSave"]').click()
    page.wait_for_function('!missionGenerator.store')
    assert 'Repris de la mission prévue' in arrived(mission)
    page.locator('.mg-kept-line .mg-card', has_text='À moi').wait_for()
    mission.start('blank')
    assert event_of(mission) == ATTACHED


def test_a_work_that_is_for_this_session_already_is_not_asked_about(in_ready_room):
    mission, room = in_ready_room()
    arrived(mission)
    mission.with_terrain().draw()
    wait_kept(mission.page, 'Fulda, deuxième soir')
    room.said['titre'] = 'Fulda, le nouveau nom'
    opened_again(mission, HERE + ASKED)
    assert 'Fulda, le nouveau nom' in arrived(mission)
    assert mission.page.locator('.mg-window').count() == 0
    assert title_of(mission) == 'Fulda, deuxième soir' and not mission.page.evaluate('missionGenerator.store.canUndo')


def test_a_work_kept_for_this_session_is_offered_in_another_tab(in_ready_room):
    mission, _ = in_ready_room()
    arrived(mission)
    mission.with_terrain().draw()
    wait_kept(mission.page, 'Fulda, deuxième soir')
    other = mission.another_tab(HERE + ASKED)
    other.page.locator('[name="arrival.resume"]').click()
    other.page.wait_for_function('missionGenerator.store')
    assert event_of(other) == ATTACHED and arrived(other).startswith('Pour mercredi')


def test_what_was_handed_in_comes_first_and_opens_in_mission_plan(in_ready_room):
    mission, _ = in_ready_room(mon_travail={'id': 'a b', 'nom': HOSTILE, 'le': '2027-01-02T18:12:00+00:00'})
    page = mission.page
    cards = page.locator('.mg-window .mg-card')
    cards.first.wait_for()
    assert [card.get_attribute('name') for card in cards.all()] == ['arrival.missionPlan', 'arrival.new']
    with page.context.expect_page() as opened:
        cards.first.click()
    assert opened.value.url == 'http://rr.test/outils/mission-plan/?partage=a%20b'
    page.locator('[name="arrival.new"]').click()                  # what is here is still here
    assert 'Repris de la mission prévue' in arrived(mission)


def test_a_file_opened_for_a_session_is_the_same_until_it_is_attached(in_ready_room, small_miz):
    mission, path = in_ready_room()[0], small_miz()
    arrived(mission)
    open_miz(mission, path)
    page = mission.page
    assert contents(give(mission).path()) == contents(path)
    page.locator('[name="event.attach"]').click()
    before = event_of(mission)
    assert before == ATTACHED and set(contents(give(mission).path())) - set(contents(path)) == {'mission_generator.json'}
    page.locator('.mg-commands .mg-button').nth(1).click()
    assert contents(give(mission).path()) == contents(path)


def test_a_session_that_is_gone_leaves_the_work_and_offers_another(in_ready_room):
    mission, room = in_ready_room(fails={})
    arrived(mission)
    mission.with_terrain().draw()
    wait_kept(mission.page, 'Fulda, deuxième soir')
    before = event_of(mission)
    room.fails['contexte'] = 404
    mission.page.reload()
    mission.page.wait_for_function('window.missionGenerator?.store')
    said = arrived(mission)
    assert 'Fulda, deuxième soir' in said and 'n’est plus à la Ready Room' in said and event_of(mission) == before
    mission.page.locator('[name="event.other"]').click()
    mission.page.get_by_text(mission.texts['event.choice.none']).wait_for()


def test_a_hostile_title_and_names_are_only_text(in_ready_room):
    who = {'nom': HOSTILE, 'etat': 'present', 'moi': False, 'escadrille': {'designation': HOSTILE, 'callsign': HOSTILE}, 'types': [HOSTILE]}
    mission, _ = in_ready_room(titre=HOSTILE, map_name=HOSTILE, inscrits=[who], champ_inconnu={'a': [1]})
    page = mission.page
    assert HOSTILE in arrived(mission)
    page.locator('[name="event.details"]').click()
    assert page.locator('.mg-pilots li').inner_text().count(HOSTILE) == 3
    page.keyboard.press('Escape')
    mission.with_terrain().draw()
    assert title_of(mission) == HOSTILE
    mission.tab('briefing')
    page.locator('.mg-foot .mg-primary').click()
    page.locator('.mg-window').get_by_role('button', name=re.compile(mission.texts['output.handIn.title'])).click()
    page.locator('[name="handIn.work"]').wait_for()
    assert page.locator('img[src=x]').count() == 0 and page.evaluate('window.pwned') is None


def test_a_work_on_another_map_is_said_before_it_is_attached_and_stays_on_its_map(at_work):
    mission, _ = at_work(theatre='GermanyCW', map_name='Germany (Cold War)')
    page = mission.page
    card = page.locator('[name="arrival.attach"]')
    assert 'ce travail est sur Syrie, la mission prévue sur' in card.inner_text().replace('\xa0', ' ')
    card.click()
    assert event_of(mission) == ATTACHED and page.evaluate(f'{STATE}.theatre') == 'Syria'
    assert page.evaluate('Boolean(missionGenerator.terrain)'), 'its terrain is still there'
