"""The assistant of the triggers: a sentence is added in one touch, reads as a sentence, and changes where one touches it."""
import re

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from user import open_miz

SIZES = [(390, 844), (1024, 768), (1440, 900)]
RECIPES = ['ambush', 'playerNear', 'reinforceAtTime', 'reinforceMaybe', 'convoyLeaves', 'fightWaits', 'reactToLosses', 'groupDestroyed',
           'threatSwitchedOff', 'troopsCarried', 'loadDelivered', 'troopsArrived', 'messageAtStart', 'radioCommand', 'flightLanded',
           'endMission']


@pytest.fixture
def tab(online):
    """tab(width, …): the tab of the triggers, in a mission that the generator drew."""
    def start(*size, seed='TIR-1', **options):
        mission = online(*(size or (1440, 900)), **options).with_terrain().draw(seed)
        mission.tab('triggers')
        return mission
    return start


def step(mission, gesture, label='op.trigger'):
    mission.step_in('triggers', gesture, label)


def click(mission, name):
    mission.field(name).click()


def add(mission, recipe):
    click(mission, 'triggers.add')
    mission.page.locator(f'.mg-window [name="new.{recipe}"]').click()


def sentences(mission):
    return mission.ask('list_triggers')['sentences']


def phrase(mission, recipe):
    return mission.page.locator(f'.mg-said[data-recipe={recipe}] .mg-phrase').inner_text().replace('\u00a0', ' ').replace('\u202f', ' ')


def blank(mission, field):
    """A blank of the sentence that is open."""
    return mission.page.locator(f'.mg-said[data-open] .mg-blank[name$=".{field}"]')


def values(mission, recipe):
    return next(sentence['values'] for sentence in sentences(mission) if sentence['recipe'] == recipe)


def grip(mission, name):
    box = mission.page.locator(f'[data-grip="{name}"]').first.bounding_box()
    return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2


def touch(mission, x, y):
    (mission.page.touchscreen.tap if mission.page.evaluate('navigator.maxTouchPoints') else mission.page.mouse.click)(x, y)


@pytest.mark.parametrize('size', SIZES)
def test_a_first_trigger_in_three_touches_and_it_is_right(tab, size):
    mission = tab(*size, touch=size[0] == 390)
    step(mission, lambda: add(mission, 'playerNear'), 'op.addTrigger')
    [sentence] = sentences(mission)
    assert sentence['problems'] == [] and sentence['values']['side'] == 'blue'
    called = mission.group(sentence['values']['spawnId'])
    assert called['side'] == 'red' and called['lateActivation'] and called['players'] == 0
    said = phrase(mission, 'playerNear')
    assert said.startswith('Quand un joueur arrive à moins de 8 km de l’objectif, faire apparaître ') and said.endswith('.')


@pytest.mark.parametrize('language', ['fr', 'en'])
def test_they_all_read_whole_and_each_can_be_added_as_it_stands(tab, language):
    mission = tab(language=language, seed='TIR-3')
    click(mission, 'triggers.add')
    window = mission.page.locator('.mg-window')
    assert window.locator('.mg-recipe').count() == len(RECIPES)
    texts = window.locator('.mg-recipe span').all_inner_texts()
    assert all(re.search(r'[.»”]$', text) and not re.search(r'[{}]|undefined|null|  |\.\s»?\.', text) for text in texts), texts
    ready = [name for name in RECIPES if window.locator(f'[name="new.{name}"]').count()]
    assert len(ready) >= 10
    mission.page.keyboard.press('Escape')
    for name in ready:
        add(mission, name)
        assert [(sentence['recipe'], sentence['problems']) for sentence in sentences(mission)] == [(name, [])]
        mission.page.locator('.mg-commands .mg-button').nth(1).click()


@pytest.mark.parametrize('size', [(390, 844), (1440, 900)])
def test_a_blank_opens_its_choice_where_it_is(tab, size):
    mission = tab(*size, touch=size[0] == 390)
    add(mission, 'playerNear')
    blank(mission, 'distanceM').click()
    step(mission, lambda: click(mission, 'trigger.distanceM+'))
    assert values(mission, 'playerNear')['distanceM'] == 9000 and '9 km' in phrase(mission, 'playerNear')
    mission.fill('trigger.distanceM', '2,5')
    assert values(mission, 'playerNear')['distanceM'] == 2500 and '2,5 km' in phrase(mission, 'playerNear')
    blank(mission, 'spawnId').click()
    groups = mission.options('trigger.spawnId')
    other = next(value for value in groups[mission.text('side.red')].values() if value != mission.field('trigger.spawnId').input_value())
    step(mission, lambda: mission.choose('trigger.spawnId', other))
    assert f"group {values(mission, 'playerNear')['spawnId']}" == other
    assert mission.field('trigger.spawnId').count() == 0                                    # one touch was all there was to do
    blank(mission, 'flightId').click()
    flight = next(iter(mission.options('trigger.flightId')[mission.text('side.blue')].values()))
    step(mission, lambda: mission.choose('trigger.flightId', flight))
    assert mission.field('trigger.side=blue').count() == 0                                  # the flight says whose sentence it is
    blank(mission, 'flightId').click()
    step(mission, lambda: mission.choose('trigger.flightId', ''))
    assert 'un joueur' in phrase(mission, 'playerNear')


@pytest.mark.parametrize('size', [(390, 844), (1440, 900)])
def test_who_comes_near_may_be_one_of_our_helicopters(tab, size):
    mission = tab(*size, touch=size[0] == 390)
    add(mission, 'ambush')
    card = lambda: mission.page.locator('.mg-said[data-open]').inner_text().replace('\u00a0', ' ')
    seen = mission.text('triggers.unseen').replace('\u00a0', ' ')
    assert 'quand un joueur arrive' in phrase(mission, 'ambush') and seen not in card()
    blank(mission, 'flightId').click()
    helicopter = mission.options('trigger.flightId')['']['un hélicoptère de notre camp']
    step(mission, lambda: mission.choose('trigger.flightId', helicopter))
    assert values(mission, 'ambush')['aircraft'] == 'helicopter' and 'flightId' not in values(mission, 'ambush')
    assert 'quand un hélicoptère de notre camp arrive à moins de' in phrase(mission, 'ambush')
    assert 'ceux de l’IA aussi' in card() and seen in card()
    blank(mission, 'flightId').click()
    assert mission.field('trigger.flightId').input_value() == helicopter
    flight = next(iter(mission.options('trigger.flightId')[mission.text('side.blue')].values()))
    mission.choose('trigger.flightId', flight)
    assert 'aircraft' not in values(mission, 'ambush') and f"group {values(mission, 'ambush')['flightId']}" == flight
    assert 'La phrase ne regarde que ce vol' in card()


def test_numbers_texts_and_colours(tab):
    mission = tab()
    add(mission, 'reinforceMaybe')
    blank(mission, 'chancePercent').click()
    slider = mission.field('trigger.chancePercent')
    slider.focus()
    step(mission, lambda: mission.page.keyboard.press('ArrowRight'))
    assert values(mission, 'reinforceMaybe')['chancePercent'] == 51 and 'avec 51 chances sur 100' in phrase(mission, 'reinforceMaybe')
    blank(mission, 'afterS').click()
    step(mission, lambda: mission.fill('trigger.afterS', 12))
    assert values(mission, 'reinforceMaybe')['afterS'] == 720 and 'À 12 min' in phrase(mission, 'reinforceMaybe')
    add(mission, 'groupDestroyed')
    blank(mission, 'text').click()
    step(mission, lambda: mission.fill('trigger.text', '<b>Bravo</b> "x"'))
    assert '« <b>Bravo</b> "x" »' in phrase(mission, 'groupDestroyed')
    step(mission, lambda: mission.fill('trigger.text', ''))
    assert 'text' not in values(mission, 'groupDestroyed') and 'afficher rien' in phrase(mission, 'groupDestroyed')
    blank(mission, 'points').click()
    mission.fill('trigger.points', 0)
    assert mission.text('refusal.NOTHING_TO_DO') in mission.page.locator('.mg-said[data-open]').inner_text()
    add(mission, 'radioCommand')
    blank(mission, 'colour').click()
    step(mission, lambda: click(mission, 'trigger.colour=green'))
    assert 'une fumée verte' in phrase(mission, 'radioCommand')
    step(mission, lambda: click(mission, 'trigger.side=red'))
    assert values(mission, 'radioCommand')['side'] == 'red'
    blank(mission, 'menuText').click()
    mission.fill('trigger.menuText', ' ')
    assert mission.text('triggers.needsText') in mission.page.locator('.mg-said[data-open]').inner_text()


@pytest.mark.parametrize('size', [(390, 844), (1440, 900)])
def test_a_text_that_is_typed_is_kept_when_another_blank_is_touched(tab, size):
    mission = tab(*size, touch=size[0] == 390)
    add(mission, 'endMission')
    blank(mission, 'text').click()
    mission.field('trigger.text').fill('Rentrez.')
    blank(mission, 'afterS').tap() if size[0] == 390 else blank(mission, 'afterS').click()
    assert values(mission, 'endMission')['text'] == 'Rentrez.'
    assert mission.field('trigger.afterS').is_visible() and mission.field('trigger.text').count() == 0


@pytest.mark.parametrize('size', [(390, 844), (1440, 900)])
def test_a_blank_is_filled_with_a_finger_on_the_map(tab, size):
    mission = tab(*size, touch=size[0] == 390)
    page = mission.page
    add(mission, 'playerNear')
    items = mission.ask('list_objects', kind='group', limit=100)['items']
    seated = next(item['id'] for item in items if (item['side'], item['category']) == ('blue', 'helicopter'))
    blank(mission, 'spawnId').click()
    click(mission, 'trigger.spawnId.pick')
    bar = page.locator('.mg-pick')
    corner = page.locator('.leaflet-container').bounding_box()
    empty = (corner['x'] + corner['width'] - 40, corner['y'] + corner['height'] - 120)
    touch(mission, *empty)
    assert mission.text('triggers.pick.none') in bar.inner_text()                           # it says so, and waits
    page.evaluate('id => missionGenerator.session.show({ kind: "group", id })', seated)
    touch(mission, *grip(mission, f'group {seated}'))
    assert bar.count() == 0 and values(mission, 'playerNear')['spawnId'] == seated
    assert blank(mission, 'spawnId').is_visible()
    blank(mission, 'around').click()
    click(mission, 'trigger.around.pick')

    def spot():
        touch(mission, *empty)
        page.locator('.mg-pick').wait_for(state='detached')
        if not page.locator('.mg-commands').is_visible():
            mission.tab('map')
    step(mission, spot)
    mission.tab('triggers')
    around = values(mission, 'playerNear')['around']
    assert around['kind'] == 'zone' and 'de Lieu 1' in phrase(mission, 'playerNear')
    zone = next(zone for zone in mission.ask('list_objects', kind='zone')['items'] if zone['id'] == around['id'])
    assert zone['name'] == 'Lieu 1'


def test_the_zone_of_the_open_sentence_is_on_the_map_and_slides(tab):
    mission = tab()
    page = mission.page
    add(mission, 'playerNear')
    zone_id = sentences(mission)[0]['zoneId']
    assert page.locator('.mg-zone-name').inner_text().replace('\u00a0', ' ') == '8 km'
    assert page.locator(f'[data-grip="zone {zone_id}"]').count() == 0                       # to read is not to move
    mission.edit()
    assert page.locator('.mg-said[data-open]').is_visible()                                 # the sentence stays beside its zone
    # a group has the number of the zone, and is locked: the zone is none of its business
    assert zone_id in [item['id'] for item in mission.ask('list_objects', kind='group', limit=100)['items']]
    mission.ask('lock_groups', groupIds=[zone_id], locked=True)
    x, y = grip(mission, f'zone {zone_id}')

    def slide():
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 40, y + 10, steps=4)
        page.mouse.up()
    step(mission, slide, 'op.moveZone')
    assert [problem['code'] for problem in sentences(mission)[0]['problems']] == ['ZONE_APART']
    blank(mission, 'distanceM').click()
    click(mission, 'trigger.distanceM+')
    assert [problem['code'] for problem in sentences(mission)[0]['problems']] == ['ZONE_APART']      # it stays where it was put
    step(mission, lambda: mission.page.get_by_role('button', name=mission.text('triggers.fix.recentre')).click())
    assert sentences(mission)[0]['problems'] == []
    page.locator('.mg-said-head').click()
    assert page.locator('.mg-zone-name').count() == 0


def test_what_the_generator_offers_is_ticked_one_by_one(tab):
    mission = tab()
    offered = mission.page.locator('[data-fold="triggers.offered"] input')
    assert offered.count() == 3 and sentences(mission) == [] and mission.field('offered.endMission').count() == 1
    step(mission, lambda: click(mission, 'offered.ambush'), 'op.addTrigger')
    assert [sentence['recipe'] for sentence in sentences(mission)] == ['ambush'] and offered.count() == 2
    while offered.count():
        offered.first.click()
    assert len(sentences(mission)) == 3 and mission.page.locator('[data-fold="triggers.offered"]').count() == 0


def remove(mission, id, answer):
    mission.select('group', id)
    mission.tab('mission')
    mission.in_panel('group.delete').click()
    whole = mission.button('choose.thisGroup')
    if whole.is_visible():
        whole.click()
    window = mission.page.locator('.mg-window')
    assert 'faire apparaître' in window.inner_text()
    window.get_by_role('button', name=mission.text(answer), exact=True).click() if answer else mission.page.keyboard.press('Escape')


def test_a_flight_that_leaves_on_the_next_day_leaves_the_tab_standing(tab):
    mission = tab()
    mission.ask('set_date_time', startS=20400)                                             # 05:40
    ours = [mission.group(item['id']) for item in mission.ask('list_objects', kind='group', side='blue', limit=200)['items']]
    flight = next(group for group in ours if group['players'])
    # « 05:00 » is on the next day: it comes back more than 24 hours after the start
    mission.ask('set_start', groupId=flight['id'], start=flight['route'][0]['type'], startS=23 * 3600 + 1200)
    mission.tab('mission')
    mission.tab('triggers')
    assert mission.field('triggers.add').count() == 1 and mission.field('offered.endMission').count() == 0
    click(mission, 'triggers.add')
    window = mission.page.locator('.mg-window')
    assert window.locator('[name="new.endMission"]').count() == 0 and window.locator('[name="new.messageAtStart"]').count() == 1


def test_a_group_that_a_sentence_names_goes_with_it_or_without_it(tab):
    mission = tab()
    add(mission, 'playerNear')
    mission.edit()
    id = values(mission, 'playerNear')['spawnId']
    is_there = lambda: any(item['id'] == id for item in mission.ask('list_objects', kind='group', limit=100)['items'])
    remove(mission, id, None)
    assert is_there() and len(sentences(mission)) == 1
    mission.step(lambda: remove(mission, id, 'delete.spoken.together.one'), 'op.delete')
    assert not is_there() and sentences(mission) == []
    mission.page.locator('.mg-commands .mg-button').nth(1).click()
    remove(mission, id, 'delete.spoken.alone')
    assert not is_there() and [problem['code'] for problem in sentences(mission)[0]['problems']] == ['REFERENCE_GONE']
    mission.tab('triggers')
    assert '⚠ retiré' in phrase(mission, 'playerNear')
    take = mission.page.get_by_role('button', name=re.compile('^Prendre '))
    if take.count():
        step(mission, take.click)
        assert sentences(mission)[0]['problems'] == []


def test_a_group_is_made_to_appear_from_its_own_settings(tab):
    mission = tab()
    patrol = next(item['id'] for item in mission.ask('list_objects', kind='group', limit=100)['items'] if item['name'].startswith('PTL'))
    mission.edit()
    mission.select('group', patrol)
    mission.tab('mission')
    mission.fold('group.triggers')
    click(mission, 'group.triggers.call')
    window = mission.page.locator('.mg-window')
    assert window.locator('button.mg-recipe').count() == 4
    mission.step(lambda: window.locator('[name="new.reinforceAtTime"]').click(), 'op.addTrigger')
    assert values(mission, 'reinforceAtTime')['spawnId'] == patrol and mission.page.locator('.mg-said[data-open]').is_visible()
    mission.select('group', patrol)
    mission.tab('mission')
    assert mission.summary('group.triggers') == 'Des renforts à l’heure dite' and mission.field('group.triggers.call').count() == 0
    mission.page.locator('[name^="group.trigger."]').click()
    assert mission.page.locator('.mg-said[data-open][data-recipe=reinforceAtTime]').is_visible()


def test_from_a_group_a_player_comes_near_this_group_and_not_the_objective(tab):
    mission = tab()
    objects = mission.ask('list_objects', kind='group', side='red', limit=200)['items']
    patrol = next(item['id'] for item in objects if item['name'].startswith('PTL'))
    mission.edit()
    mission.select('group', patrol)
    mission.tab('mission')
    mission.fold('group.triggers')
    click(mission, 'group.triggers.call')
    mission.page.locator('.mg-window [name="new.playerNear"]').click()
    around = values(mission, 'playerNear')['around']
    assert around['kind'] == 'zone' or around == {'kind': 'group', 'id': patrol}


def test_a_sentence_that_lost_all_that_it_named_is_put_right_in_one_touch(tab):
    mission = tab()
    add(mission, 'reactToLosses')
    lost = values(mission, 'reactToLosses')
    refs = [{'kind': 'group', 'id': lost[field]} for field in ('groupId', 'spawnId')]
    mission.ask('delete_objects', refs=refs, evenIfReferenced=True)
    mission.tab('mission')
    mission.tab('triggers')
    take = mission.page.get_by_role('button', name=re.compile('^Prendre '))
    assert [problem['code'] for problem in sentences(mission)[0]['problems']] == ['REFERENCE_GONE'] * 2 and take.count() == 1
    step(mission, take.click)
    assert 'REFERENCE_GONE' not in [problem['code'] for problem in sentences(mission)[0]['problems']]


def test_who_is_there_already_is_said_with_a_distance_that_suits(tab):
    mission = tab()
    add(mission, 'playerNear')
    blank(mission, 'distanceM').click()
    mission.fill('trigger.distanceM', 90)
    [problem] = sentences(mission)[0]['problems']
    assert problem['code'] == 'ALREADY_THERE'
    mission.tab('mission')
    mission.unfold()
    mission.field('check.sentence').click()                                                 # the list of the checks leads to it
    step(mission, lambda: mission.page.get_by_role('button', name=re.compile('^Attendre ')).click())
    assert sentences(mission)[0]['problems'] == [] and values(mission, 'playerNear')['distanceM'] < 90000


def problem_line(mission):
    return mission.page.locator('.mg-said[data-open] .mg-warnings').inner_text().replace('\u00a0', ' ').replace('\u202f', ' ')


def test_the_radio_menu_names_no_threat_that_the_players_do_not_know(tab):
    mission = tab()
    add(mission, 'threatSwitchedOff')
    known = values(mission, 'threatSwitchedOff')['menuText']
    assert re.match(r'^Couper : \S+$', known.replace('\u00a0', ' ')), known
    weapon = known.split(' ')[-1]
    mission.page.evaluate("missionGenerator.setWork({ intel: 'none' }); missionGenerator.show('triggers')")
    assert f'« {weapon} »' in problem_line(mission)
    mission.tab('mission')
    mission.unfold()
    assert mission.field('check.sentence').count() == 1
    mission.tab('triggers')
    step(mission, mission.page.get_by_role('button', name='Écrire « Couper la menace »').click)
    assert values(mission, 'threatSwitchedOff')['menuText'] == 'Couper la menace'
    assert mission.page.locator('.mg-said[data-open] .mg-warnings').count() == 0
    mission.page.locator('.mg-said[data-open] [name$=".remove"]').click()
    add(mission, 'threatSwitchedOff')
    assert values(mission, 'threatSwitchedOff')['menuText'] == 'Couper la menace'


def test_a_group_that_no_longer_waits_is_said_where_it_is_unticked_and_under_its_sentence(tab):
    mission = tab()
    add(mission, 'reinforceAtTime')
    called = values(mission, 'reinforceAtTime')['spawnId']
    mission.edit()
    mission.select('group', called)
    mission.tab('mission')
    mission.fold('group.orders')
    orders = mission.page.locator('[data-fold="group.orders"]')
    assert 'Une phrase des déclencheurs' not in orders.inner_text()
    click(mission, 'orders.late')
    assert 'Une phrase des déclencheurs le fait venir' in orders.inner_text() and not mission.group(called)['lateActivation']
    mission.tab('triggers')
    assert 'Son groupe est là dès le départ' in problem_line(mission)
    step(mission, mission.page.get_by_role('button', name='Le faire attendre la phrase').click)
    assert mission.group(called)['lateActivation'] and mission.page.locator('.mg-said[data-open] .mg-warnings').count() == 0


def test_a_message_that_goes_to_the_enemy_of_its_flight_goes_back_to_it(tab):
    mission = tab()
    add(mission, 'flightLanded')
    mission.run('set_trigger', {'sentenceId': sentences(mission)[0]['id'], 'values': {'side': 'red'}})
    assert 'le message part à son adversaire' in problem_line(mission)
    step(mission, mission.page.get_by_role('button', name='Passer la phrase au camp bleu').click)
    assert values(mission, 'flightLanded')['side'] == 'blue' and sentences(mission)[0]['problems'] == []


def test_the_zone_of_a_column_rolls_with_it_and_it_is_said(online):
    mission = online().with_terrain().draw('TIR-1', genre='interdiction')
    mission.tab('triggers')
    add(mission, 'playerNear')
    [sentence] = sentences(mission)
    column = mission.group(sentence['values']['around']['id'])
    zone = next(zone for zone in mission.ask('list_objects', kind='zone')['items'] if zone['id'] == sentence['zoneId'])
    assert sentence['problems'] == [] and (zone['x'], zone['y']) == (column['x'], column['y'])
    assert 'Sa zone avance avec' in mission.page.locator('.mg-said[data-open]').inner_text().replace('\u00a0', ' ')
    mission.edit()
    assert mission.page.locator('.mg-zone').count() == 1 and mission.page.locator('.mg-zone-grip').count() == 0


def test_the_triggers_of_a_file_are_shown_kept_and_lead_to_the_map(online, small_miz):
    mission = online()
    open_miz(mission, small_miz())
    mission.tab('triggers')
    mission.unfold()
    assert mission.text('triggers.file') in mission.page.locator('.mg-panel').inner_text()
    before = mission.page.evaluate('missionGenerator.store.state')
    name = mission.page.locator('.mg-triggers .mg-seen').first
    name.click()
    assert not mission.page.evaluate('missionGenerator.store.canUndo') and before is not None


def test_the_sentence_that_is_open_is_forgotten_with_its_mission(online, small_miz):
    mission = online()
    for sentences_open in (1, 0):                                      # the second mission has a sentence with the same number
        open_miz(mission, small_miz())
        mission.tab('triggers')
        if sentences_open:
            add(mission, 'messageAtStart')
        else:
            mission.run('add_trigger', {'recipe': 'messageAtStart', 'name': 'x', 'values': values_kept})
        mission.page.locator('.mg-said').first.wait_for()
        assert mission.page.locator('.mg-said').count() == 1
        assert mission.page.locator('.mg-said[data-open]').count() == sentences_open
        values_kept = values(mission, 'messageAtStart')


def screens(mission):
    yield 'offered'
    add(mission, 'playerNear')
    blank(mission, 'around').click()
    yield 'place'
    add(mission, 'radioCommand')
    blank(mission, 'colour').click()
    yield 'colour'
    add(mission, 'endMission')
    blank(mission, 'text').click()
    yield 'text'
    click(mission, 'triggers.add')
    yield 'twelve'


@pytest.mark.parametrize('language', ['fr', 'en'])
@pytest.mark.parametrize('width', [360, 390, 1024, 1440])
def test_nothing_overflows_and_every_text_is_readable(tab, width, language):
    mission, wrong = tab(width, 844, language=language, touch=width < 768), {}
    for screen in screens(mission):
        if small := mission.page.evaluate(SMALL_TARGETS):
            wrong.setdefault(str(small[:4]), []).append(screen)
        for theme in THEMES:
            set_theme(mission.page, theme)
            for found in mission.page.evaluate(OVERFLOW) + mission.page.evaluate(CONTRAST):
                wrong.setdefault(found, []).append(f'{theme}, {screen}')
    assert not wrong, '\n'.join(f'{found}: {len(places)} times, first in {places[0]}' for found, places in wrong.items())
