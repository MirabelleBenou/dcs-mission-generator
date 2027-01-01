"""« Le combat », in the order of a close support: what is chosen there is in the mission, in what the page says, and in the next draw."""


def plain(text):
    return text.replace('\u00a0', ' ').replace('\u202f', ' ')


def support(mission, seed='MIX-1'):
    mission.start('generate')
    mission.field('order.genre=support').click()
    mission.unfold()
    mission.fill('order.seed', seed)
    return mission


def drawn(mission, button='order.generate'):
    mission.button(button).click()
    mission.page.wait_for_function('missionGenerator.store')
    mission.unfold()
    return plain(mission.page.locator('[data-fold="mission.draw"]').inner_text())


def test_a_close_support_says_first_what_it_is_before_and_after_the_draw(online):
    mission = support(online(language='fr').with_terrain())
    assert 'aux prises avec une force adverse ; les vols viennent la détruire. Cette force est l’objectif.' in plain(
        mission.page.locator('.mg-genres').inner_text())
    drawn(mission)
    about = plain(mission.page.locator('.mg-heading p').inner_text())
    assert about.startswith('Nos troupes sont aux prises avec l’adversaire') and 'L’adversaire est l’objectif' in about, about


def test_the_sizes_that_are_chosen_are_drawn_said_and_kept_for_another_draw(online):
    mission = support(online(language='fr').with_terrain())
    mission.choose('order.theirSize', 'large')
    mission.choose('order.ourSize', 'small')
    said = drawn(mission)
    assert 'véhicules face à face : adversaire 1' in said.lower() and 'fois nos troupes : elles peuvent être perdues' in said, said
    forces = mission.page.evaluate('missionGenerator.store.state.meta.generator.order.forces')
    assert forces == {'enemy': 'large', 'friends': 'small'}
    before = mission.page.evaluate('missionGenerator.store.state.meta.generator.order.seed')
    mission.button('order.again').click()
    mission.page.wait_for_function(f'missionGenerator.store.state.meta.generator.order.seed !== "{before}"')
    assert mission.page.evaluate('missionGenerator.store.state.meta.generator.order.forces') == forces
    mission.button('list.changeOrder').click()
    mission.unfold()
    assert mission.field('order.theirSize').input_value() == 'large' and mission.field('order.ourSize').input_value() == 'small'


def test_the_sizes_are_asked_of_a_close_support_alone(online):
    mission = support(online().with_terrain())
    assert mission.field('order.theirSize').count() == 1
    mission.field('order.genre=strike').click()
    assert mission.field('order.theirSize').count() == 0


def test_the_start_of_the_fight_is_chosen_said_and_set_again_from_the_result(online):
    mission = support(online(language='fr').with_terrain())
    assert mission.field('order.fightMinutes').count() == 0
    mission.choose('order.fightStart', 'before')
    slider = mission.field('order.fightMinutes')
    assert slider.input_value() == '3'
    slider.press('ArrowRight')
    slider.press('ArrowRight')
    said = drawn(mission)
    assert 'premiers tirs viennent environ 5 min avant qu’il soit sur place' in said, said
    assert mission.page.evaluate('missionGenerator.store.state.meta.generator.order.fight') == {'starts': 'before', 'minutes': 5}
    mission.field('fight.set').click()
    fight = next(one for one in mission.ask('list_triggers')['sentences'] if one['recipe'] == 'fightWaits')
    assert mission.field(f'trigger.{fight["id"]}').get_attribute('aria-expanded') == 'true'


def test_a_fight_that_waits_for_nobody_warns_that_the_flights_may_be_late(online):
    mission = support(online(language='fr').with_terrain())
    mission.choose('order.fightStart', 'atOnce')
    assert 'les vols peuvent arriver trop tard' in plain(mission.page.locator('[data-fold="order.fight"]').inner_text())
    said = drawn(mission)
    assert 'dès le début de la mission, sans attendre les vols' in said and 'après les premiers tirs' in said, said
    assert mission.field('fight.set').count() == 0
    mission.tab('briefing')
    assert 'sans attendre les vols' in plain(mission.page.locator('.mg-briefing').inner_text())


def test_a_warning_about_the_two_forces_goes_once_somebody_put_it_right(online):
    mission = support(online(language='fr').with_terrain())
    mission.choose('order.theirSize', 'large')
    mission.choose('order.ourSize', 'small')
    assert 'fois nos troupes' in drawn(mission)
    ours = mission.page.evaluate('missionGenerator.store.state.meta.generator.summary.success.friendsId')
    for _ in range(7):
        mission.run('add_unit', {'groupId': ours})
    mission.unfold()
    said = plain(mission.page.locator('[data-fold="mission.draw"]').inner_text())
    assert 'nos troupes 11' in said and 'fois nos troupes' not in said, said
