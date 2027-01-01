"""The genre « Transport » of the draw: what the order asks, what the result says of the men, and the briefing."""
import os
import re
from pathlib import Path

import pytest

from checks import OVERFLOW, SMALL_TARGETS

SIZES = [(800, 1090), (1280, 650), (390, 844)]
HIPS = dict(type='Mi-8MT', count=2, side='red', period='coldWar')
SHOTS = os.environ.get('MG_SHOTS')


def shot(mission, size, name):
    """A picture for whoever asks for them: MG_SHOTS is the folder where they go."""
    if SHOTS:
        mission.page.screenshot(path=str(Path(SHOTS) / f'{size[0]}x{size[1]}_{name}.png'))


def in_sight(locator):
    locator.evaluate("element => element.scrollIntoView({ block: 'start' })")


@pytest.mark.parametrize('size', SIZES, ids=lambda size: f'{size[0]}x{size[1]}')
def test_a_transport_is_asked_drawn_and_told(online, size):
    mission = online(*size, touch=size[0] != 1280).with_terrain()
    page, text = mission.page, mission.text
    mission.start('generate', HIPS)
    button = mission.field('order.genre=transport')
    button.click()
    assert page.get_by_text(text('genre.transport.untried.lines')).is_visible()
    in_sight(button)
    shot(mission, size, '1_formulaire')
    mission.unfold()
    assert mission.field('order.crews').input_value() == '2'
    in_sight(mission.field('order.crews'))
    assert page.evaluate(SMALL_TARGETS) == []
    shot(mission, size, '2_vols')
    assert page.evaluate(OVERFLOW) == []

    mission.order('LIFT-1')
    mission.button('order.generate').click()
    page.wait_for_function('missionGenerator.store')
    page.wait_for_timeout(1000)
    shot(mission, size, '3_resultat')
    summary = page.evaluate('missionGenerator.store.state.meta.generator.summary')
    assert summary['genre'] == 'transport' and [load['groups'] for load in summary['lift']['loads']] == [2]
    mission.unfold()
    panel = page.locator('.mg-panel').inner_text()
    assert re.search(r'2 groupes sont à terre à la dépose avant \d\d:\d\d', panel)
    assert 'Dépose, tenue par' in panel and text('list.toDrop') in panel and text('genre.transport.untried.lines') in panel
    # those who get off are listed with those who climb aboard, and not with what the user put himself
    assert text('list.role.placed') not in panel
    in_sight(page.locator('[data-fold="mission.draw"]'))
    shot(mission, size, '4_tirage')
    assert page.evaluate(OVERFLOW) == []

    mission.tab('briefing')
    page.wait_for_timeout(500)
    told = page.locator('.mg-panel').inner_text().replace('\u00a0', ' ').replace('\u202f', ' ')
    for said in ('Nos troupes tiennent la dépose', '16 fantassins, en 2 groupes', '« Prise »', '« Dépose »'):
        assert said in told, said
    in_sight(page.get_by_text('Objectif', exact=True).first)
    shot(mission, size, '5_briefing')
    assert page.evaluate(OVERFLOW) == []


def test_without_a_cabin_the_order_says_it_and_adds_who_has_one(online):
    mission = online(800, 1090).with_terrain()
    mission.start('generate', dict(type='F-4E-45MC', count=2, side='blue', period='coldWar'))
    mission.field('order.genre=transport').click()
    mission.unfold()
    assert mission.page.get_by_text(mission.text('order.noCarrier')).is_visible()
    mission.field('order.noAttack.add').click()
    assert mission.page.get_by_text(mission.text('order.noCarrier')).count() == 0
    mission.order('LIFT-2')
    mission.button('order.generate').click()
    mission.page.wait_for_function('missionGenerator.store')
    loads = mission.page.evaluate('missionGenerator.store.state.meta.generator.summary.lift')
    assert len(loads['loads']) == 1 and len(loads['sentences']) == 1, 'the flight of the AI takes them, and a sentence counts them'


def test_the_time_limit_of_a_sentence_may_be_left_out(online):
    mission = online(800, 1090).with_terrain()
    mission.start('generate', HIPS)
    mission.field('order.genre=transport').click()
    mission.order('LIFT-1')
    mission.button('order.generate').click()
    mission.page.wait_for_function('missionGenerator.store')
    values = "missionGenerator.store.run('list_triggers', {}).sentences[0].values.beforeS ?? null"
    assert mission.page.evaluate(values) > 0
    mission.tab('triggers')
    mission.page.locator('.mg-panel .mg-blank').first.click()
    limit = mission.page.get_by_label(mission.text('triggers.blank.beforeS'), exact=True)
    limit.fill('')
    limit.press('Tab')
    mission.page.wait_for_function(f'({values}) === null')
    limit = mission.page.get_by_label(mission.text('triggers.blank.beforeS'), exact=True)
    assert limit.input_value() == ''
    limit.fill('50')
    limit.press('Tab')
    mission.page.wait_for_function(f'({values}) === 3000')
