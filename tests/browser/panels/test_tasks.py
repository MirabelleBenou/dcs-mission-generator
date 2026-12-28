"""What a group is told along its route: a task is chosen by its sentence, and its target is shown on the map."""
import re

import pytest

from user import drag_line, open_miz

FROM, TO = {'x': 40400, 'y': 7600}, {'x': 60400, 'y': 17600}
MIDDLE = {'x': 50400, 'y': 12600}


@pytest.fixture
def front(online):
    """front(type=…, …): a flight that goes to three tanks of the other side, and another one beside it: `mission.id`, `.foe`, `.other`."""
    def start(width=1440, height=900, language='fr', touch=False, **more):
        mission = online(width, height, language, touch).with_terrain()
        mission.start('blank')
        usual = {'side': 'blue', 'country': 'CJTF Blue', 'type': 'Mi-24P', 'count': 2, 'player': True, 'start': 'air', 'pos': FROM,
                 'route': [{'pos': MIDDLE}, {'pos': TO}]}
        put = lambda **given: mission.ask('add_flight', **{**usual, **given})['groupId']
        mission.id = put(name='Meneur', **more)
        mission.other = put(name='Partenaire', pos={'x': 40400, 'y': 12600}, **more)
        tanks = {'side': 'red', 'country': 'USSR', 'name': 'Chars', 'units': [{'type': 'T-55', 'count': 3}]}
        mission.foe = mission.ask('add_group', pos=TO, **tanks)['groupId']
        choose(mission, mission.id)
        return mission
    return start


def choose(mission, id):
    mission.select('group', id)
    mission.tab('mission')
    if mission.page.locator('[data-fold="group.tasks"] [aria-expanded=true]').count() == 0:
        mission.fold('group.tasks')


def told(mission, id=None):
    """`[(point, task of DCS, its params)]`: what the group is told, without what DCS puts there by itself."""
    points = mission.ask('get_object', ref={'kind': 'group', 'id': id or mission.id}, parts=['tasks'])['object']['tasks']
    return [(index, entry['id'], entry['params']) for index, point in enumerate(points) for entry in list(point['params']['tasks'] or [])
            if not entry['auto']]


def sentence(mission, start):
    """The value of the first sentence of the list that starts so."""
    texts = {text: value for group in mission.options('tasks.add').values() for text, value in group.items()}
    return next(value for text, value in texts.items() if text.startswith(start))


def add(mission, start):
    mission.choose('tasks.add', sentence(mission, start))


def touch(mission, id):
    """A finger, or the mouse, on the symbol of a group, once it is in sight."""
    page = mission.page
    page.evaluate('id => missionGenerator.session.show({ kind: "group", id })', id)
    page.locator('.mg-pick').wait_for()
    box = page.locator(f'[data-grip="group {id}"]').first.bounding_box()
    middle = (box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    page.touchscreen.tap(*middle) if page.evaluate('navigator.maxTouchPoints') else page.mouse.click(*middle)


def heads(mission):
    return [text.split('\n')[0] for text in mission.page.locator('.mg-task-head').all_inner_texts()]


def test_a_fighter_told_to_attack_the_ground_no_longer_leaves_it_alone(front):
    mission = front(type='F-4E-45MC', role='cap', player=False)

    def spared():
        start = mission.ask('get_object', ref={'kind': 'group', 'id': mission.id}, parts=['tasks'])['object']['tasks'][0]
        actions = [entry['params']['action']['params'] for entry in start['params']['tasks'] if entry['id'] == 'WrappedAction']
        return [action['value'] for action in actions if action.get('name') == 17]                # « no attack on the ground »
    assert spared() == [True]
    mission.ask('set_objective', groupId=mission.foe)
    ready = mission.options('tasks.add')[mission.text('tasks.ready')]
    attack = next(text for text in ready if text.startswith('Attaquer'))
    assert mission.text('flight.task.CAS') in attack                                        # the list says it first
    mission.step(lambda: mission.choose('tasks.add', ready[attack]), 'op.addTask')
    assert mission.group(mission.id)['task'] == 'CAS' and spared() == []


def test_a_whole_sentence_is_one_gesture(front):
    mission = front()
    ready = mission.options('tasks.add')[mission.text('tasks.ready')]
    [escort] = [text for text in ready if text.startswith('Escorter Partenaire')]
    assert 'Escorte' in escort                                              # it says that the role of the flight changes with it
    mission.step(lambda: mission.choose('tasks.add', ready[escort]), 'op.addTask')
    assert mission.group(mission.id)['task'] == 'Escort'
    [(point, task, params)] = told(mission)
    assert (point, task, params['groupId']) == (0, 'Escort', mission.other)
    assert mission.summary('group.tasks') == 'Escorter Partenaire'
    card = mission.page.locator('.mg-task', has=mission.page.locator('[aria-expanded=true]'))
    assert mission.text('task.unseen') in card.inner_text()                                 # and no DCS has shown it yet


@pytest.mark.parametrize('width, height, finger', [(1440, 900, False), (390, 844, True)])
def test_the_target_is_shown_on_the_map(front, width, height, finger):
    mission = front(width, height, touch=finger)
    page = mission.page
    add(mission, 'Attaquer un groupe…')
    assert mission.text('pick.foe') in page.locator('.mg-pick').inner_text() and told(mission) == []
    touch(mission, mission.other)                                           # one of ours: said, and the map still waits
    assert mission.text('refusal.WRONG_TARGET.friendly') in page.locator('.mg-pick').inner_text() and told(mission) == []
    # the route ends on the target and covers it with its last point: the finger means the target
    touch(mission, mission.foe)
    [(point, task, params)] = told(mission)
    assert (point, task, params['groupId']) == (1, 'AttackGroup', mission.foe)
    assert page.locator('.mg-pick').count() == 0 and mission.chosen()['id'] == mission.id
    assert page.locator('.mg-task-head[aria-expanded=true]').is_visible()                    # back in the panel, open


def test_a_unit_a_place_and_a_runway(front):
    mission = front(type='F-16C_50', role='strike')
    page = mission.page
    add(mission, 'Attaquer une seule unité…')
    touch(mission, mission.foe)
    add(mission, 'Bombarder un endroit…')
    touch(mission, mission.foe)
    [(_, _, unit), (_, _, bomb)] = [one for one in told(mission) if one[1] in ('AttackUnit', 'Bombing')]
    assert unit['unitId'] in [one['id'] for one in mission.group(mission.foe)['units']]
    assert (bomb['x'], bomb['y']) == (pytest.approx(TO['x'], abs=600), pytest.approx(TO['y'], abs=600))
    base = mission.ask('list_airbases', near=FROM, text='Rayak', limit=1)['airbases'][0]
    mission.ask('set_airbase', airbaseId=base['id'], side='red')
    add(mission, 'Bombarder une piste…')
    page.evaluate('({ x, y }) => { window.at = missionGenerator.store.run("add_group", { side: "red", country: "USSR", name: "Piste", '
                  'pos: { x: x + 2500, y }, units: [{ type: "T-55", count: 1 }] }).groupId; }', base)
    touch(mission, page.evaluate('at'))
    assert [params['runwayId'] for _, task, params in told(mission) if task == 'BombingRunway'] == [base['id']]


def test_what_a_task_says_can_be_changed_moved_and_taken_away(front):
    mission = front()
    add(mission, 'Tourner sur place')
    [(point, _, orbit)] = told(mission)
    assert point == 2 and orbit['pattern'] == 'Circle'
    ground = mission.page.evaluate('({ x, y }) => missionGenerator.terrain.altitudeM({ x, y })', TO)
    assert orbit['altitude'] > ground                                                       # above the sea, and above the mountains
    mission.step(lambda: mission.fill('task.altM', 450), 'op.task')
    assert told(mission)[0][2]['altitude'] == 450 and heads(mission)[-1] == 'Tourner en cercle à 450 m'
    mission.step(lambda: mission.choose('task.point', '1'), 'op.task')
    assert told(mission)[0][0] == 1
    mission.unfold()
    mission.step(lambda: mission.fill('task.duration', 12), 'op.task')
    mission.step(lambda: mission.fill('task.chancePct', 40), 'op.task')
    mission.step(lambda: mission.fill('task.stopFlag', 'fini'), 'op.task')
    [(_, task, params)] = told(mission)
    assert (task, params['condition']) == ('ControlledTask', {'probability': 40})
    assert params['stopCondition'] == {'duration': 720, 'userFlag': 'fini'}
    assert '12 min' in mission.page.locator('.mg-task-head[aria-expanded=true]').inner_text()
    mission.fill('task.duration', '')
    assert told(mission)[0][2]['stopCondition'] == {'userFlag': 'fini'}
    mission.step(lambda: mission.field('task.remove').click(), 'op.removeTask')
    assert told(mission) == [] and mission.summary('group.tasks') == mission.text('tasks.none')


@pytest.mark.parametrize('finger', [False, True])
def test_the_order_of_the_tasks_with_a_drag_or_two_buttons(front, finger):
    mission = front(1024, 768, touch=finger)
    for task, params in (('setFrequency', {'mhz': 130, 'modulation': 'AM'}), ('attackGroup', {'targetId': mission.foe}),
                         ('orbit', {'pattern': 'circle', 'altM': 900})):
        mission.ask('add_task', groupId=mission.id, index=1, task=task, params=params)
    dcs = lambda: [params['action']['id'] if task == 'WrappedAction' else task for index, task, params in told(mission) if index == 1]
    assert dcs() == ['SetFrequency', 'AttackGroup', 'Orbit']
    held = [text for text in mission.page.locator('.mg-task:has(.mg-grip)').all_inner_texts()]
    first = next(i for i, text in enumerate(held) if '130 MHz' in text)
    mission.step(lambda: drag_line(mission, first + 1, first), 'op.moveTask')
    assert dcs() == ['AttackGroup', 'SetFrequency', 'Orbit']
    mission.field('task.1.0').click()
    assert mission.field('task.earlier').is_disabled()
    mission.step(lambda: mission.field('task.later').click(), 'op.moveTask')
    assert dcs() == ['SetFrequency', 'AttackGroup', 'Orbit']
    assert mission.field('task.1.1').get_attribute('aria-expanded') == 'true'               # it stays open where it went
    mission.field('task.later').click()                                                      # nothing is done after an orbit without end
    assert dcs() == ['SetFrequency', 'AttackGroup', 'Orbit']
    assert mission.field('task.1.1').get_attribute('aria-expanded') == 'true'


def test_a_task_of_a_file_keeps_its_name_and_stays_off_until_somebody_asks(front):
    mission = front()
    mission.ask('add_task', groupId=mission.id, index=1, task='orbit', params={'pattern': 'circle', 'altM': 900},
                name='Attente', enabled=False)
    entry = lambda: next(one for one in list(mission.group(mission.id)['tasks'][1]['params']['tasks']))
    mission.field('task.1.0').click()
    assert 'Attente' in mission.field('task.1.0').inner_text() and mission.text('task.off') in mission.field('task.1.0').inner_text()
    mission.fill('task.altM', 800)
    assert (entry()['name'], entry()['enabled'], entry()['params']['altitude']) == ('Attente', False, 800)
    mission.step(lambda: mission.field('task.enabled').click(), 'op.task')
    assert (entry()['name'], entry()['enabled']) == ('Attente', True) and mission.field('task.enabled').count() == 0


def test_an_orbit_ends_at_an_hour_and_an_escort_at_a_point_of_the_others(front):
    mission = front(type='F-15C', role='escort')
    mission.ask('set_date_time', startS=20400)                                             # 05:40
    add(mission, 'Tourner sur place')
    mission.unfold()
    mission.step(lambda: mission.fill('task.atS', '06:10'), 'op.task')
    [(_, _, params)] = told(mission)
    assert params['stopCondition'] == {'time': 1800} and '06:10' in mission.page.locator('.mg-task-head[aria-expanded=true]').inner_text()
    mission.fill('task.atS', '05:40')
    assert '05:40' in mission.page.locator('.mg-task .mg-refusal:visible').inner_text() and told(mission)[0][2] == params
    mission.fill('task.atS', '05:00')                                                       # missed, and not that of the next day
    assert mission.text('hour.isBefore', hour='05:00', start='05:40') == mission.page.locator('.mg-task .mg-refusal:visible').inner_text()
    assert told(mission)[0][2] == params
    mission.field('task.remove').click()
    add(mission, 'Escorter Partenaire')
    mission.step(lambda: mission.choose('task.untilIndex', '1'), 'op.task')
    assert [(params['lastWptIndexFlag'], params['lastWptIndex']) for _, task, params in told(mission)] == [(True, 2)]
    mission.step(lambda: mission.choose('task.untilIndex', ''), 'op.task')
    assert [params['lastWptIndex'] for _, task, params in told(mission)] == [3]


def test_an_hour_after_midnight_is_said_to_be_that_of_the_next_day(front):
    mission = front()
    mission.ask('set_date_time', startS=22 * 3600)
    add(mission, 'Tourner sur place')
    mission.unfold()
    said = mission.page.locator('.mg-task').get_by_text(mission.text('hour.nextDay'), exact=True)
    mission.step(lambda: mission.fill('task.atS', '23:30'), 'op.task')
    assert said.count() == 0
    mission.step(lambda: mission.fill('task.atS', '01:00'), 'op.task')
    assert told(mission)[0][2]['stopCondition'] == {'time': 3 * 3600} and said.is_visible()


def put_guns(mission, name, far_m):
    """Guns at a distance from the tanks, there where the ground is free."""
    pos = mission.page.evaluate("""([{ x, y }, farM]) => Array.from({ length: 72 }, (_, i) => i * Math.PI / 36)
      .map(way => ({ x: x + farM * Math.cos(way), y: y + farM * Math.sin(way) }))
      .find(at => missionGenerator.store.run('apply_batch', { label: 'x', dryRun: true, operations: [{ op: 'add_group', input: {
        side: 'red', country: 'USSR', pos: at, units: [{ type: 'ZU-23 Emplacement', count: 1 }] } }] }, 'x').ok)""", [TO, far_m])
    units = [{'type': 'ZU-23 Emplacement', 'count': 1}]
    return mission.ask('add_group', side='red', country='USSR', name=name, pos=pos, units=units)['groupId']


@pytest.mark.parametrize('width, height, finger', [(1440, 900, False), (390, 844, True)])
def test_what_a_flight_attacks_goes_away_and_the_flight_is_given_another_target(front, width, height, finger):
    mission = front(width=width, height=height, touch=finger)
    page, lone = mission.page, mission.foe
    near, far = put_guns(mission, 'Bitube', 800), put_guns(mission, 'Loin', 3000)
    mission.ask('add_task', groupId=mission.id, index=2, task='attackGroup', params={'targetId': lone})
    mission.ask('set_objective', groupId=lone)
    target = lambda: [params['groupId'] for _, task, params in told(mission) if task == 'AttackGroup']
    is_there = lambda id: any(item['id'] == id for item in mission.ask('list_objects', kind='group', limit=50)['items'])
    window = page.locator('.mg-window')
    press = lambda button: button.tap() if finger else button.click()

    def take_away():
        mission.select('group', lone)
        mission.tab('mission')
        press(mission.in_panel('group.delete'))
        window.wait_for()
    give = lambda key, **params: window.get_by_role('button', name=mission.text(key, **params), exact=True)
    take_away()
    said = window.text_content()
    assert 'AttackGroup' not in said and mission.text('retarget.title.one', flights='Meneur') in said and '800' in said
    press(give('kit.close'))
    assert is_there(lone) and target() == [lone]
    # the closest one, in one step
    take_away()
    press(give('retarget.give', flights='Meneur'))
    assert not is_there(lone) and target() == [near]
    page.evaluate('missionGenerator.store.undo()')
    assert is_there(lone) and target() == [lone]
    # another one, shown on the map: nothing goes away before it is
    take_away()
    press(give('retarget.onMap'))
    assert is_there(lone)
    touch(mission, far)
    page.wait_for_function("!document.querySelector('.mg-pick')")
    assert not is_there(lone) and target() == [far]
    page.evaluate('missionGenerator.store.undo()')
    take_away()
    press(give('retarget.leave.one'))
    assert not is_there(lone) and target() == [lone]                                         # the panel of the flight says that it is gone


def test_a_flight_that_only_has_its_start_turns_above_its_ground(front):
    mission = front()
    alone = mission.ask('add_flight', side='blue', country='CJTF Blue', type='Mi-24P', count=1, player=False, start='groundCold', pos=FROM)
    choose(mission, alone['groupId'])
    add(mission, 'Tourner sur place')
    ground = mission.page.evaluate('point => missionGenerator.terrain.altitudeM(point)', FROM)
    [(_, _, orbit)] = told(mission, alone['groupId'])
    assert ground + 300 <= orbit['altitude'] <= ground + 350


def test_what_would_never_be_done_is_refused_where_it_is_asked(front):
    mission = front()
    mission.ask('add_task', groupId=mission.id, index=1, task='orbit', params={'pattern': 'circle', 'altM': 300})
    add(mission, 'Changer de fréquence')
    assert told(mission)[0][0] == 0                                                         # from the start: before the orbit
    mission.page.evaluate('id => missionGenerator.session.selection.set({ kind: "group", id, point: 2 })', mission.id)
    add(mission, 'Tourner sur place')
    assert mission.text('refusal.NEVER_REACHED') in mission.page.locator('.mg-refusal:visible').inner_text()
    assert len(told(mission)) == 2


JOBS = {
    'helicopter': dict(type='Mi-24P'), 'fighter': dict(type='F-16C_50', role='cap'), 'tanker': dict(type='KC-135', player=False, count=1),
    'awacs': dict(type='E-3A', player=False, count=1),
}


@pytest.mark.parametrize('kind', [*JOBS, 'vehicle'])
def test_every_task_of_the_list_can_be_given_and_opened(front, kind):
    """Each one with what it asks for, in French and in English: a text that lacks is an error of the console, which fails the test."""
    mission = front(language='en' if kind in ('fighter', 'vehicle') else 'fr', **JOBS.get(kind, {}))
    page = mission.page
    if kind == 'vehicle':
        mission.troops = mission.ask('add_group', side='blue', country='CJTF Blue', name='Troupe', pos={'x': 41400, 'y': 7600},
                                     units=[{'type': 'M-113', 'count': 2}], route=[{'pos': {'x': 42400, 'y': 8600}}])['groupId']
        choose(mission, mission.troops)
    page.evaluate('void (window.first = missionGenerator.store.state)')
    offered = [value for group in mission.options('tasks.add').values() for value in group.values() if value]
    assert len(offered) >= 7
    wrong = {}
    for value in offered:
        mission.choose('tasks.add', value)
        if page.locator('.mg-pick').count():
            answer = give_target(mission, page.locator('.mg-pick p').inner_text())
            if answer:
                wrong[value] = answer
                page.keyboard.press('Escape')
                continue
        if refusal := page.locator('.mg-field:has([name="tasks.add"]) [role=alert]:visible').all_inner_texts():
            wrong[value] = refusal
            continue
        mission.unfold()
        head = page.locator('.mg-task-head[aria-expanded=true]').inner_text()
        if re.search(r'\{|undefined|NaN', head):
            wrong[value] = head
        while page.evaluate('missionGenerator.store.state !== first && missionGenerator.store.canUndo'):
            page.evaluate('missionGenerator.store.undo()')
    assert wrong == {}


def give_target(mission, asked):
    """Answers the map with what it asks for, and gives what it still says."""
    page, text = mission.page, mission.text
    if asked == text('pick.groupIds'):
        page.evaluate("""id => { const { store } = missionGenerator;
          store.run('add_task', { groupId: id, index: 0, task: 'waitForTransport' }); }""", waiting(mission))
        id = waiting(mission)
    elif asked == text('pick.airbaseId'):
        id = page.evaluate("""() => { const { store } = missionGenerator;
          const base = store.run('list_airbases', { near: { x: 40400, y: 7600 }, text: 'Rayak' }).airbases[0];
          return store.run('add_group', { side: 'red', country: 'USSR', name: 'Piste', pos: { x: base.x + 2500, y: base.y },
            units: [{ type: 'T-55', count: 1 }] }).groupId; }""")
    else:
        id = mission.other if asked == text('pick.friend') else mission.foe
    touch(mission, id)
    bar = page.locator('.mg-pick p')
    return bar.inner_text() if bar.count() else ''


def waiting(mission):
    """Some troops of its side, put there once."""
    page = mission.page
    known = [item['id'] for item in mission.ask('list_objects', kind='group', limit=50)['items'] if item['name'] == 'Attend']
    return known[0] if known else mission.ask('add_group', side='blue', country='CJTF Blue', name='Attend', pos={'x': 43400, 'y': 7600},
                                              units=[{'type': 'M-113', 'count': 1}])['groupId']


def test_what_the_file_says_and_we_do_not_know_is_shown_and_kept(online, small_miz):
    mission = online().with_terrain()
    open_miz(mission, small_miz())
    page = mission.page
    mission.edit()
    items = mission.ask('list_objects', kind='group', limit=50)['items']
    page.evaluate('void (window.before = missionGenerator.store.state)')
    seen = 0
    for id in [item['id'] for item in items if item['category'] != 'static']:
        choose(mission, id)
        for i in range(page.locator('.mg-task-head').count()):
            page.locator('.mg-task-head').nth(i).click()
            seen += 1
    assert seen and page.evaluate('missionGenerator.store.state === before')
