"""« Générer… »: from the order to a mission that can be changed, drawn again whole or in part, and undone in one step."""
import math
import re

import pytest

from checks import OVERFLOW
from user import HIND, open_miz


def groups(mission):
    return mission.ask('list_objects', kind='group', limit=200)['items']


def sets(mission):
    return mission.page.locator('.mg-set')


def test_an_order_gives_a_mission_that_can_be_flown_and_one_undo_takes_it_away(online):
    mission = online().with_terrain()
    page = mission.page
    mission.start('generate')
    assert mission.field('order.genre=strike').get_attribute('aria-checked') == 'true'
    mission.order('TIR-1', fighters=True)
    mission.button('order.generate').click()
    page.wait_for_function('missionGenerator.store')
    placed = groups(mission)
    assert {'red', 'blue'} <= {group['side'] for group in placed} and any(group['category'] == 'helicopter' for group in placed)
    assert page.locator('.mg-heading p').inner_text().startswith(mission.text('list.objective', objective='').removesuffix('.'))
    assert page.locator('.mg-why li').count() > 0 and page.locator('.mg-checks .mg-wrong').count() == 0
    assert mission.button('order.again').is_visible()
    page.keyboard.press('Control+z')
    assert groups(mission) == [] and page.evaluate('missionGenerator.store.state.meta.generator') is None
    page.keyboard.press('Control+y')
    assert groups(mission) == placed


def test_a_draw_that_breaks_says_so_and_changes_nothing(online):
    mission = online().with_terrain()
    page = mission.page
    mission.start('generate')
    mission.order('TIR-1')
    page.evaluate("""() => {
        window.kept = [Math.imul, console.error];
        window.logged = [];
        Math.imul = () => { throw new Error('broken on purpose'); };
        console.error = error => logged.push(error.message);
    }""")
    mission.button('order.generate').click()
    page.get_by_text(mission.text('order.broke')).wait_for()
    assert page.evaluate('Boolean(missionGenerator.store)') is False
    assert page.evaluate('logged') == ['broken on purpose']
    page.evaluate('() => { [Math.imul, console.error] = window.kept; }')
    mission.button('order.generate').click()
    page.wait_for_function('missionGenerator.store')


STATE = 'missionGenerator.store.state'


def places_of(mission):
    return mission.page.evaluate("""() => missionGenerator.store.run('list_objects', { kind: 'group', limit: 200 }).items
      .map(({ id }) => missionGenerator.store.run('get_object', { ref: { kind: 'group', id } }).object)
      .map(({ id, name, units, route }) => [id, name, units.map(({ type, x, y }) => [type, x, y]),
        route.map(({ x, y, type, etaS }) => [x, y, type, etaS])])""")


@pytest.mark.parametrize('width,height,touch,side', [(800, 1090, True, 'blue'), (1280, 650, False, 'red'), (390, 844, True, 'red')])
def test_a_mission_made_elsewhere_is_drawn_on_around_the_flights_of_its_author(online, small_miz, width, height, touch, side):
    mission = online(width, height, touch=touch).with_terrain()
    page = mission.page
    open_miz(mission, small_miz())
    page.evaluate(f'void (window.opened = {STATE})')
    his = places_of(mission)
    page.locator('.mg-foot [name=generate]').click()
    mission.field(f'order.side={side}').click()
    mission.unfold()
    assert page.get_by_text(mission.text('order.flightsThere.text')).is_visible()
    mission.button('order.generate').click()
    page.wait_for_function(f'{STATE}.meta.generator')
    flown, drawn = {'blue': 11, 'red': 14}[side], {one[0]: one for one in places_of(mission)}
    for was in his:
        now = drawn[was[0]]
        # the helicopter had no way: it is given one, from where it is
        assert now == was or (now[0] == flown == 14 and now[:3] == was[:3] and now[3][0] == was[3][0] and len(now[3]) > 2), was[1]
    assert page.evaluate(f"{STATE}.meta.generator.order.players.flights") == [{'groupId': flown}]
    page.evaluate('missionGenerator.store.undo()')
    assert page.evaluate(f'{STATE} === window.opened')


def test_a_draw_that_breaks_once_the_mission_is_changed_gives_it_back_as_it_was(online, small_miz):
    mission = online(allow='broken on purpose').with_terrain()
    page = mission.page
    open_miz(mission, small_miz())
    page.evaluate(f"""() => {{
        window.opened = {STATE};
        let isBroken = false;
        missionGenerator.store.subscribe(() => {{
            if (isBroken) return;
            isBroken = true;
            throw new Error('broken on purpose');
        }});
    }}""")
    page.locator('.mg-foot [name=generate]').click()
    mission.button('order.generate').click()
    page.get_by_text(mission.text('order.broke')).wait_for()
    assert page.evaluate(f'{STATE} === window.opened && !missionGenerator.store.canUndo')
    assert mission.button('order.generate').is_visible(), 'the order is still there to be changed'
    mission.button('order.generate').click()
    page.wait_for_function(f'{STATE}.meta.generator')


def test_a_first_draw_that_breaks_once_it_is_placed_leaves_no_mission_and_keeps_the_order(online):
    mission = online(allow='broken on purpose').with_terrain()
    page = mission.page
    mission.start('generate')
    mission.field('order.genre=support').click()
    mission.order('TIR-1')
    page.evaluate("""() => {
        const { fitBounds } = L.Map.prototype;
        L.Map.prototype.fitBounds = function () { L.Map.prototype.fitBounds = fitBounds; throw new Error('broken on purpose'); };
    }""")
    mission.button('order.generate').click()
    page.get_by_text(mission.text('order.broke')).wait_for()
    assert page.evaluate('Boolean(missionGenerator.store)') is False
    assert mission.field('order.genre=support').get_attribute('aria-checked') == 'true'
    mission.button('order.generate').click()
    page.wait_for_function('missionGenerator.store')
    assert page.evaluate(f"{STATE}.meta.generator.order.seed") == 'TIR-1'


SUCCESS = {'support': 'success.support.', 'interdiction': 'success.interdiction', 'airDefence': 'success.airDefence.'}


@pytest.mark.parametrize('genre,language,width,touch', [
    ('support', 'fr', 390, True), ('support', 'en', 1440, False), ('interdiction', 'en', 390, True), ('interdiction', 'fr', 1024, False),
    ('airDefence', 'fr', 1440, False), ('airDefence', 'en', 1024, True)])
def test_each_genre_is_drawn_as_it_comes_and_says_what_it_is_won_with_and_when(online, genre, language, width, touch):
    mission = online(width, 844, language=language, touch=touch).with_terrain()
    page = mission.page
    mission.start('generate')
    choice, go = mission.field(f'order.genre={genre}'), mission.button('order.generate')
    choice.tap() if touch else choice.click()
    assert mission.text(f'genre.{genre}.draw') in page.locator('.mg-genres').inner_text()
    go.tap() if touch else go.click()
    page.wait_for_function('missionGenerator.store')
    noted = page.evaluate('missionGenerator.store.state.meta.generator')
    assert (noted['order']['genre'], noted['order']['lang']) == (genre, language)
    if width < 1024:
        mission.tab('mission')
    said = page.locator('[data-fold="mission.draw"] .mg-notice').inner_text()
    sentences = [text.split('{')[0] for key, text in mission.texts.items() if key.startswith(SUCCESS[genre])]
    assert said.startswith(mission.text('success.title')) and any(sentence in said for sentence in sentences), said
    assert re.search(r'\d\d:\d\d', said)
    assert page.locator('.mg-checks .mg-wrong').count() == 0
    if genre == 'support':
        told = {sentence['recipe']: sentence for sentence in mission.ask('list_triggers')['sentences']}
        assert set(told) == {'radioCommand', 'fightWaits'}                # he marks the enemy for who asks, and the fight waits for them
        assert told['radioCommand']['values']['menuText'] == {'fr': 'Demander le fumigène', 'en': 'Ask for smoke'}[language]


@pytest.mark.parametrize('genre', ['interdiction', 'support'])
def test_the_hours_of_the_draw_are_those_of_the_briefing(online, genre):
    mission = online().with_terrain().draw('HEURE-3', genre=genre)
    said = mission.page.locator('[data-fold="mission.draw"] .mg-notice').inner_text()
    hours = [f'{int(h)} h {m}'.removesuffix(' 00') for h, m in re.findall(r'vers (\d\d):(\d\d)', said)]
    mission.tab('briefing')
    told = mission.page.locator('.mg-briefing').inner_text().replace('\u00a0', ' ')
    assert hours and all(f'vers {hour}' in told for hour in hours), f'{said} / {told}'


def test_the_side_of_the_players_is_for_the_briefing_and_says_so(online):
    mission = online().with_terrain().draw('CAMP-1')
    before = groups(mission)
    mission.tab('settings')
    assert mission.page.get_by_text(mission.text('settings.side.text')).is_visible()
    mission.field('settings.side=red').click()
    assert mission.page.get_by_text(mission.text('settings.side.text')).is_visible() and groups(mission) == before


def test_another_genre_has_its_own_objectives_and_the_arrows_choose_it(online):
    mission = online().with_terrain()
    mission.start('generate')
    mission.unfold()
    kinds = lambda: set(mission.field('order.nature').evaluate('list => [...list.options].map(option => option.value)'))
    mission.choose('order.nature', 'depot')
    mission.field('order.genre=strike').focus()
    mission.page.keyboard.press('ArrowRight')
    assert mission.field('order.genre=support').get_attribute('aria-checked') == 'true'
    assert mission.field('order.nature').input_value() == 'any' and kinds() == {'any', 'armour', 'mechanised'}
    assert mission.field('order.friendly').count() == 0
    mission.field('order.genre=airDefence').click()
    assert kinds() == {'any', 'samSite', 'earlyWarning'}
    mission.choose('order.nature', 'samSite')
    mission.field('order.genre=strike').click()
    assert mission.field('order.nature').input_value() == 'samSite', 'the strike has it too'


def test_what_the_draw_is_won_with_is_no_longer_said_once_the_enemy_was_moved(online):
    mission = online().with_terrain().draw('APP-1', genre='support')
    page = mission.page
    notice = page.locator('[data-fold="mission.draw"] .mg-notice')
    assert notice.count() == 1
    foe = page.evaluate('missionGenerator.store.state.meta.objective.group')
    # wherever the ground takes them
    moved = page.evaluate("""id => [0, 45, 90, 135, 180, 225, 270, 315].some(byBearingDeg => missionGenerator.store.run('move_objects',
      { refs: [{ kind: 'group', id }], byBearingDeg, byDistanceM: 900 }, 'op.move').ok)""", foe)
    assert moved and notice.count() == 0
    page.keyboard.press('Control+z')
    assert notice.count() == 1


@pytest.mark.parametrize('language,width,touch', [('fr', 390, True), ('en', 1440, False)])
def test_a_base_and_a_place_too_far_for_the_session_the_draw_says_first_what_it_would_take(online, language, width, touch):
    mission = online(width, 844, language=language, touch=touch).with_terrain()
    page = mission.page
    mission.start('generate')
    mission.field('order.session=60').click()
    # the same draw every time: against the runway of Hama itself, no other base would do and none is named
    mission.order('TIR-1')
    palmyra = mission.field('order.base.0').locator('option', has_text='Palmyra').first.get_attribute('value')
    mission.choose('order.base.0', palmyra)
    mission.choose('order.near', 'Hama')
    mission.unfold()
    mission.fill('order.seed', 'TIR-2')                         # some draws find no base that would do
    mission.button('order.generate').click()
    page.wait_for_function('missionGenerator.store')
    [first, *_] = page.evaluate('missionGenerator.store.state.meta.generator.refused')
    assert (first['code'], first['params']['sessionMin']) == ('TOO_FAR_FOR_SESSION', 60)
    if width < 1024:
        mission.tab('mission')
    said = page.locator('.mg-far').inner_text()
    assert first['params']['base'] in said and re.search(r'\d+ km', said) and '{' not in said, said
    mission.unfold()
    assert mission.text('check.TOO_FAR') in page.locator('.mg-checks .mg-wrong').first.inner_text()
    assert said not in page.locator('[data-fold="mission.draw"]').inner_text(), 'once is enough'
    # once the flight is gone, or its way shorter, nobody says it any more
    mission.run('delete_objects', {'refs': [{'kind': 'group', 'id': g['id']} for g in groups(mission) if g['category'] == 'helicopter']})
    assert page.locator('.mg-far').count() == 0


@pytest.mark.parametrize('width,height,touch', [(390, 844, True), (1440, 900, False)])
def test_what_a_draw_says_first_is_in_sight_after_each_draw(online, width, height, touch):
    mission = online(width, height, touch=touch).with_terrain()
    page, far = mission.page, mission.page.locator('.mg-far')
    press = lambda button: button.tap() if touch else button.click()
    mission.start('generate')
    mission.field('order.session=60').click()
    mission.unfold()
    tiyas = mission.field('order.base.0').locator('option', has_text='Tiyas').first.get_attribute('value')
    mission.choose('order.base.0', tiyas)
    mission.choose('order.near', 'Homs')
    mission.unfold()
    mission.fill('order.seed', 'TIR-2')
    for draw in range(3):
        press(mission.button('order.generate'))
        page.wait_for_function('missionGenerator.store?.state.meta.generator')
        far.wait_for()
        panel, said = page.locator('.mg-panel').bounding_box(), far.bounding_box()
        assert page.locator('.mg-panel').evaluate('panel => panel.scrollTop') == 0, draw
        assert said['y'] >= panel['y'] and said['y'] + said['height'] <= panel['y'] + panel['height'], draw
        base = page.evaluate('missionGenerator.store.state.meta.generator.refused')[0]['params']['base']
        assert base == 'Al Qusayr' and 'partir d’Al Qusayr' in far.inner_text(), base
        mission.unfold()
        press(mission.in_panel('list.changeOrder'))              # low in the panel: that is where it was left


def test_another_draw_says_what_is_too_far_beside_the_flight_that_is_chosen(online):
    mission = online().with_terrain()
    page = mission.page
    mission.start('generate')
    mission.field('order.session=60').click()
    mission.unfold()
    tiyas = mission.field('order.base.0').locator('option', has_text='Tiyas').first.get_attribute('value')
    mission.choose('order.base.0', tiyas)
    mission.choose('order.near', 'Homs')
    mission.button('order.generate').click()
    page.wait_for_function('missionGenerator.store?.state.meta.generator')
    mission.edit()
    mission.select('group', next(group['id'] for group in groups(mission) if group['category'] == 'helicopter'))
    mission.unfold()
    for draw in range(3):
        page.locator('.mg-panel').evaluate('panel => { panel.scrollTop = 900; }')
        mission.button('order.again').click()
        page.wait_for_function("document.querySelector('.mg-panel').scrollTop === 0")
        # the numbers of the groups are given again: what is in hand is still the flight, and not what has its number now
        assert mission.group(mission.chosen()['id'])['category'] == 'helicopter' and page.locator('.mg-far').is_visible(), draw
    ground = next(group['id'] for group in groups(mission) if group['category'] == 'vehicle')
    mission.select('group', ground)
    assert page.locator('.mg-far').count() == 0


def test_the_same_seed_gives_the_same_mission_and_another_draw_another(online):
    first = online().with_terrain().draw('TIR-7')
    same = groups(first)
    first.button('order.again').click()
    assert groups(first) != same and first.page.evaluate('missionGenerator.store.state.meta.generator.order.seed') != 'TIR-7'
    assert groups(online().with_terrain().draw('TIR-7')) == same


def test_another_position_moves_one_group_and_leaves_the_others(online):
    mission = online().with_terrain().draw('TIR-1')
    before = {group['name']: (group['x'], group['y']) for group in groups(mission)}
    row = mission.page.locator('.mg-part', has_text=mission.text('list.role.close')).locator('.mg-item').first
    row.click()
    mission.edit()
    mission.button('group.anotherPlace').click()
    moved = [name for name, place in {g['name']: (g['x'], g['y']) for g in groups(mission)}.items() if before.get(name) != place]
    assert moved and len(moved) < len(before)
    assert mission.group(mission.chosen()['id'])['name'] in moved
    mission.page.keyboard.press('Control+z')
    assert {group['name']: (group['x'], group['y']) for group in groups(mission)} == before


def test_what_is_touched_or_put_by_hand_stays_through_another_draw(online):
    mission = online().with_terrain().draw('TIR-1')
    touched = next(group for group in groups(mission) if group['side'] == 'red' and group['category'] == 'vehicle')
    mission.select('group', touched['id'])
    mission.edit()
    mission.fill('group.name', 'À moi')
    mission.button('group.back').click()
    mission.button('order.again').click()
    assert [group for group in groups(mission) if group['name'] == 'À moi']


def test_what_stays_through_the_next_draw_is_said_by_site(online):
    mission = online().with_terrain().draw('TIR-1')
    items = groups(mission)
    site = {item['id']: mission.group(item['id'])['meta'].get('site') for item in items}
    piece = next(item for item in items if item['side'] == 'red' and list(site.values()).count(site[item['id']]) > 1)
    whole = {item['name'] for item in items if site[item['id']] == site[piece['id']]}
    mission.run('move_objects', {'refs': [{'kind': 'group', 'id': piece['id']}], 'byBearingDeg': 90, 'byDistanceM': 60})
    mission.unfold()
    mission.in_panel('list.changeOrder').click()
    said = mission.page.locator('.mg-panel').inner_text()
    assert f"({site[piece['id']]})" in said and said.count(mission.text('order.kept', list='')[:20]) == 1
    mission.button('order.back').click()
    mission.button('order.again').click()
    assert whole <= {item['name'] for item in groups(mission)}
    mission.page.locator('#toast', has_text=mission.text('order.stayed.one', names=site[piece['id']])).wait_for()


def test_a_flight_whose_route_was_changed_is_named_after_another_draw(online):
    mission = online().with_terrain().draw('TIR-1')
    flight = next(item for item in groups(mission) if mission.group(item['id'])['meta'].get('role') == 'flight')
    to = {axis: mission.group(flight['id'])['route'][1][axis] + 3000 for axis in 'xy'}
    mission.run('move_waypoint', {'groupId': flight['id'], 'index': 1, 'to': to})
    mission.unfold()
    mission.button('order.again').click()
    mission.page.locator('#toast', has_text=mission.text('order.stayedRoute.one', names=flight['name'])).wait_for()


def test_a_flight_put_by_hand_is_led_to_the_objective_of_each_draw(online):
    mission = online().with_terrain()
    mission.start('blank')
    [base] = mission.ask('list_airbases', text='Rayak')['airbases']
    flight = mission.ask('add_flight', side='blue', country='CJTF Blue', type='Mi-24P', count=2, player=True, start='parkingCold',
                         airbaseId=base['id'])['groupId']

    def far_from_objective():
        objective = mission.page.evaluate('missionGenerator.store.state.meta.objective')
        place = mission.group(objective['group']) if 'group' in objective else next(
            target for target in mission.ask('list_objects', kind='target')['items'] if target['id'] == objective['target'])
        return min(math.dist((point['x'], point['y']), (place['x'], place['y'])) for point in mission.group(flight)['route'])
    mission.button('foot.generate').click()
    mission.order('TIR-5')
    mission.button('order.generate').click()
    mission.page.wait_for_function('missionGenerator.store.state.meta.generator')
    assert far_from_objective() < 5000
    mission.button('order.again').click()
    assert far_from_objective() < 5000 and len(mission.group(flight)['units']) == 2


def test_the_budget_is_the_same_number_wherever_it_is_said(online):
    mission = online().with_terrain()
    for seed in ('TIR-1', 'TIR-2', 'TIR-3', 'TIR-4'):
        mission.draw(seed) if seed == 'TIR-1' else mission.button('order.again').click()
        summary = mission.page.evaluate('missionGenerator.store.state.meta.generator.summary')
        spent, left = summary['threatPoints'] + summary['alreadyThere'], summary['unspent']
        assert spent + left['points'] == summary['budget']
        mission.unfold()
        said = mission.page.locator('.mg-section', has_text=mission.text('list.draw')).inner_text()
        assert mission.text('list.budget.other', n=spent, budget=summary['budget']) in said
        number = 'one' if left['points'] < 2 else 'other'
        assert (mission.text(f"unspent.{left['code']}.{number}", n=left['points']) in said) is (left['points'] > 0)


@pytest.mark.parametrize('genre', ['strike', 'support', 'interdiction', 'airDefence'])
def test_the_way_to_the_objective_has_one_length_wherever_it_is_said(online, genre):
    mission = online().with_terrain()
    mission.draw('TIR-1', genre=genre)
    mission.unfold()
    far, minutes = mission.page.locator('.mg-facts b').all_inner_texts()[:2]
    [reason] = [why for why in mission.page.evaluate('missionGenerator.store.state.meta.generator.summary.objective.why')
                if why['code'] == 'FLIGHT_FROM_BASE']
    said = mission.page.locator('[data-fold="mission.draw"]').inner_text()
    assert mission.text('why.FLIGHT_FROM_BASE', base=reason['params']['base'], distance=far, minutes=minutes.split()[0]) in said


def test_a_site_of_medium_range_only_comes_when_it_is_asked_for(online):
    mission = online().with_terrain()
    mission.start('generate')
    mission.unfold()
    assert mission.field('order.mediumRange').count() == 0
    mission.choose('order.nature', 'samSite')
    mission.field('order.mediumRange').set_checked(True)
    mission.order('TIR-6')
    mission.button('order.generate').click()
    mission.page.wait_for_function('missionGenerator.store')
    noted = mission.page.evaluate('missionGenerator.store.state.meta.generator')
    assert noted['order']['objective'] == {'kind': 'samSite', 'sam': 'medium'}
    assert 'MEDIUM_RANGE_ASKED' in [reason['code'] for reason in noted['summary']['objective']['why']]


def test_the_whole_way_with_the_keyboard(online):
    mission = online().with_terrain()
    page, press = mission.page, mission.page.keyboard.press
    page.get_by_role('button', name=mission.texts['start.generate.title']).focus()
    press('Enter')
    mission.fly(**HIND)
    mission.field('order.period=coldWar').focus()
    press('ArrowRight')
    assert mission.field('order.period=modern').get_attribute('aria-checked') == 'true'
    mission.button('order.generate').focus()
    press('Enter')
    page.wait_for_function('missionGenerator.store')
    rows = page.locator('.mg-item')
    rows.nth(1).focus()
    press('Enter')
    assert mission.chosen() and rows.nth(1).get_attribute('aria-current') == 'true'
    page.locator('.mg-foot .mg-primary').focus()
    press('Enter')
    assert page.locator('.mg-window').evaluate('window => window.contains(document.activeElement)')
    press('Escape')
    assert page.locator('.mg-window').count() == 0


# ---- what was put as one thing

@pytest.fixture
def with_sets(online):
    """A generated mission where a battery stands in several groups."""
    mission = online().with_terrain().draw('TIR-1')
    assert sets(mission).count() > 0
    return mission


def test_a_set_takes_one_line_that_shows_it_whole_and_unfolds(with_sets):
    mission, line = with_sets, sets(with_sets).first
    page, title = mission.page, line.locator('b').first.inner_text()
    assert re.search(r'\d+ \w+', line.locator('small').first.inner_text())
    line.locator('.mg-item').click()
    main = mission.chosen()
    assert main['kind'] == 'group'
    mission.button('list.unfold', name=title.removesuffix(' ✎')).click()
    pieces = sets(mission).first.locator('.mg-set-pieces .mg-item')
    assert pieces.count() > 1
    pieces.nth(1).click()
    assert mission.chosen()['id'] != main['id'] and pieces.nth(1).get_attribute('aria-current') == 'true'
    page.locator('.mg-set button[aria-expanded=true]').first.click()
    assert page.locator('.mg-set-pieces').count() == 0


def choose_in_set(mission):
    """Chooses the main piece of the first set, in edit mode; gives the names of the whole set."""
    page = mission.page
    sets(mission).first.locator('.mg-set-line [name^="set."]').click()
    names = sets(mission).first.locator('.mg-set-pieces b').all_inner_texts()
    sets(mission).first.locator('.mg-set-line .mg-item').click()
    mission.edit()
    page.wait_for_selector('[name=choose-together]')
    return names


@pytest.mark.parametrize('whole', [True, False])
def test_taking_a_piece_away_offers_the_whole_site_first(with_sets, whole):
    mission, page = with_sets, with_sets.page
    names, before = choose_in_set(mission), {group['name'] for group in groups(mission)}
    mission.in_panel('group.delete').click()
    window = page.locator('.mg-window')
    choice = window.locator('.mg-primary')
    assert choice.inner_text().strip().lower() == mission.text('choose.wholeSite').lower()
    (choice if whole else window.get_by_role('button', name=mission.text('choose.thisGroup'))).click()
    page.wait_for_function("!document.querySelector('.mg-window')")
    gone = before - {group['name'] for group in groups(mission)}
    assert gone == set(names) if whole else len(gone) == 1 and gone < set(names)
    page.keyboard.press('Control+z')
    assert {group['name'] for group in groups(mission)} == before


def come_closer(mission):
    """As close to the piece that is chosen as it takes for nothing else to be under its symbol: from further, a finger has to choose."""
    page, chosen = mission.page, mission.group(mission.chosen()['id'])
    for _ in range(6):
        if not page.locator('#map .mg-tag', has_text=re.compile(r'\+ ?\d')).count():
            return
        page.evaluate("""({ x, y }) => {
          const { lat, lon } = RPMM.dcsToLl('Syria', x, y), map = RPMM.map();
          map.setView([lat, lon], map.getZoom() + 1, { animate: false });
        }""", {'x': chosen['x'], 'y': chosen['y']})
        page.wait_for_timeout(100)
    raise AssertionError('two groups stand on one another')


def test_dragging_a_piece_takes_the_whole_site_unless_told_otherwise(with_sets):
    mission, page = with_sets, with_sets.page
    names, places = choose_in_set(mission), lambda: {group['name']: (group['x'], group['y']) for group in groups(mission)}
    come_closer(mission)


    def drag():
        before, mark = places(), page.locator(f'.mg-mark[data-grip="group {mission.chosen()["id"]}"]').bounding_box()
        x, y = mark['x'] + mark['width'] / 2, mark['y'] + mark['height'] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 30, y + 10, steps=3)
        page.mouse.up()
        return {name for name, place in places().items() if place != before[name]}
    assert drag() == set(names)
    page.locator('[name=choose-together]').click()
    alone = drag()
    assert len(alone) == 1 and alone < set(names)


# ---- several flights, each with its role

@pytest.mark.parametrize('width, touch', [(390, True), (1024, True), (1440, False)])
def test_each_flight_has_a_role_and_someone_to_fly_it(online, width, touch):
    mission = online(width, 844, touch=touch).with_terrain()
    page = mission.page
    mission.start('generate')
    mission.unfold()
    mission.choose('order.type.0', 'Mirage-F1CE')
    mission.choose('order.role.0', 'cap')
    alone = page.get_by_text(mission.text('order.noAttack'))
    assert alone.is_visible()                                         # it holds the sky, and nobody attacks
    mission.field('order.addFlight').click()
    assert alone.count() == 0
    mission.choose('order.type.1', 'F-16C_50')
    assert page.get_by_text('ce modèle date de 1991').is_visible()
    mission.choose('order.role.1', 'cap')
    assert alone.is_visible() and mission.field('order.role.1').input_value() == 'cap'          # it can do that too
    mission.choose('order.type.1', 'Mi-24P')
    roles = mission.field('order.role.1')
    assert roles.input_value() == '' and alone.count() == 0           # but a helicopter cannot
    greyed = roles.locator('option:disabled').all_inner_texts()
    assert len(greyed) == 3 and all('pas d’arme' in text or 'pas pour' in text for text in greyed), greyed
    # nobody could take a seat where the AI flies alone
    mission.field('order.addOther').click()
    note = page.get_by_text(mission.text('order.crew.nobody'))
    assert note.count() == 0
    assert page.evaluate(OVERFLOW) == []
    mission.button('order.generate').click()
    page.wait_for_function('missionGenerator.store')
    asked = page.evaluate('missionGenerator.store.state.meta.generator.order.players.flights')
    assert asked[:2] == [{'type': 'Mirage-F1CE', 'count': 4, 'role': 'cap'}, {'type': 'Mi-24P', 'count': 2, 'role': 'strike'}]
    assert (asked[2]['role'], asked[2]['crew'], 'for' in asked[2]) == ('strike', 'ai', False)
    if width < 1024:
        mission.tab('mission')
    mission.unfold()
    mission.button('list.changeOrder').click()
    said = page.locator('.mg-panel').inner_text().replace('\u00a0', ' ')
    assert '4 × Mirage F1CE, CAP, sans soutien' in said and '2 × Mi-24P, attaque, sans soutien' in said
    mission.unfold()
    for index in (1, 0):
        mission.field(f'order.removeFlight.{index}').click()
    assert note.is_visible()
