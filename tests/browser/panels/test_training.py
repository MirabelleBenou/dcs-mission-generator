"""« Un entraînement », in « Sauvegarder… »: the same flights against another enemy, as a file; the mission that is open does not move."""
import re
import zipfile

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from test_generate import groups
from user import draw_together, open_miz

STATE = 'missionGenerator.store.state'


def open_training(mission):
    """The window of the training, above the one that ends a mission."""
    page = mission.page
    if page.locator('[data-tab=mission]:visible').count():
        mission.tab('mission')
    page.locator('.mg-foot .mg-primary').click()
    page.locator('.mg-window').get_by_role('button', name=mission.texts['output.training.title']).click()
    window = page.locator('.mg-window').last
    assert window.locator('h2').text_content() == mission.texts['training.title']
    return window


def texts_of(path):
    with zipfile.ZipFile(path) as archive:
        assert archive.testzip() is None
        return {name: archive.read(name).decode('utf-8', 'replace') for name in archive.namelist()}


@pytest.mark.parametrize('width,height,touch,language', [(390, 844, True, 'fr'), (1024, 768, True, 'en'), (1440, 900, False, 'fr')])
def test_a_training_is_given_with_the_same_flights_and_nothing_of_the_enemy(online, tmp_path, width, height, touch, language):
    mission = draw_together(online(width, height, touch=touch, language=language).with_terrain())
    page = mission.page
    page.evaluate(f'void (window.before = {STATE})')
    names = page.evaluate("""() => missionGenerator.store.run('list_objects', { kind: 'group', limit: 200 }).items
      .filter(group => group.side === 'red').map(group => group.name)""")
    types = page.evaluate(f'{STATE}.meta.generator.summary.package.flights.map(flight => flight.type)')
    window = open_training(mission)
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    window.locator('[name="training.around=same"]').click()
    assert mission.texts['training.around.same.text'] in window.inner_text()
    window.locator('[name="training.level=easier"]').click()
    assert page.evaluate(OVERFLOW) == []
    files = []
    for label in ('training.draw', 'training.again'):
        with page.expect_download() as download:
            window.get_by_role('button', name=mission.texts[label], exact=True).click()
        path = tmp_path / download.value.suggested_filename
        download.value.save_as(path)
        files.append(path)
    assert files[0] != files[1], 'another one has a name of its own'
    title = {'fr': 'Entraînement', 'en': 'Training'}[language]
    for path in files:
        assert path.name.startswith(title) and path.suffix == '.miz'
        inside = texts_of(path)
        said = '\n'.join(inside.values())
        assert names and [name for name in names if re.search(rf'(?<!\w){re.escape(name)}(?!\w)', said)] == []
        assert title in inside['l10n/DEFAULT/dictionary'] and all(f'"{type}"' in inside['mission'] for type in types)
    assert files[-1].name in window.inner_text(), 'the window says what was saved'
    assert page.evaluate(OVERFLOW) == []
    assert page.evaluate(f'{STATE} === before'), 'the mission that is open is the real one'
    page.keyboard.press('Escape')
    assert page.locator('.mg-window').count() == 1
    page.keyboard.press('Escape')

    open_miz(mission, files[0])
    page.wait_for_function(f'{STATE}.meta.generator.summary.training')
    assert page.evaluate(f'{STATE}.meta.generator.order.difficulty') == 'easy'


def test_what_stays_and_what_does_not_is_said_first_in_every_theme(online):
    mission = online(390, 844).with_terrain().draw('TIR-3')
    page, far = mission.page, {'x': 41234, 'y': 98765}
    mission.run('add_zone', {'name': 'Attente', 'shape': 'circle', 'pos': far, 'radiusM': 500})
    mission.run('add_trigger', {'recipe': 'messageAtStart', 'values': {'text': 'Bonne chasse.', 'side': 'blue'}})
    window = open_training(mission)
    stays, left = [window.locator('.mg-notice', has_text=mission.texts[key]).inner_text() for key in ('training.stays', 'training.left')]
    assert '1 zone' in stays and '1 de vos phrases' in left
    assert {theme: wrong for theme in THEMES if not set_theme(page, theme) and (wrong := page.evaluate(CONTRAST))} == {}


def test_without_a_draw_the_card_says_what_it_waits_for(online):
    mission = online().with_terrain()
    mission.start('blank')
    mission.page.locator('.mg-foot .mg-primary').click()
    card = mission.page.locator('.mg-window .mg-card', has_text=mission.texts['output.training.title'])
    assert mission.texts['output.training.none'] in card.inner_text() and card.evaluate('card => card.tagName') == 'DIV'


@pytest.mark.parametrize('width,height,touch', [(390, 844, True), (1440, 900, False)])
def test_the_order_has_it_among_the_kinds_of_mission_with_the_flights_of_players_and_those_of_the_ai(online, width, height, touch):
    mission = online(width, height, touch=touch).with_terrain()
    page, texts = mission.page, mission.texts
    mission.start('generate')
    assert mission.field('order.genre=training').count() == 0, 'there is nothing to train for yet'
    mission.button('order.back').click()
    draw_together(mission)
    page.evaluate(f'void (window.before = {STATE})')
    mission.unfold()
    mission.in_panel('list.changeOrder').click()
    mission.field('order.genre=training').click()
    panel = page.locator('.mg-panel')
    names = page.evaluate(f'{STATE}.meta.generator.summary.package.flights.map(flight => flight.name)')
    said = panel.inner_text()
    assert texts['order.players'] in said and texts['training.byAi'] in said and all(name in said for name in names)
    assert mission.field('order.side=blue').count() == 0, 'nothing else is asked'
    assert page.evaluate(OVERFLOW) == [] and page.evaluate(SMALL_TARGETS) == []
    mission.field('training.level=easier').click()
    with page.expect_download() as download:
        page.locator('[name=generate]').click()
    name = download.value.suggested_filename
    assert re.match(r'Entraînement.*_\d{4}-\d\d-\d\d_\d{4}\.miz$', name)
    panel.get_by_text(name).wait_for()
    assert page.evaluate(f'{STATE} === before'), 'the mission that is open is the real one'
    mission.field('order.genre=strike').click()
    assert mission.field('order.genre=strike').get_attribute('aria-checked') == 'true'
    assert mission.field('order.side=blue').count() == 1 and mission.button('order.generate').count() == 1


def test_a_frequency_that_somebody_chose_is_said_to_stay(online):
    mission = online().with_terrain().draw('TIR-3')
    flight = next(item for item in groups(mission) if mission.group(item['id'])['meta'].get('role') == 'flight')
    mission.run('set_group', {'groupId': flight['id'], 'frequencyMhz': 271.3})
    window = open_training(mission)
    assert flight['name'] in window.locator('.mg-notice', has_text=mission.texts['training.chosen']).inner_text()


def test_a_training_of_a_mission_made_elsewhere_leaves_out_the_objective_that_its_author_had_put(online, small_miz):
    mission = online().with_terrain()
    page = mission.page
    open_miz(mission, small_miz())
    target = next(group for group in groups(mission) if group['name'] == 'Target')
    mission.run('set_objective', {'groupId': target['id']})
    page.locator('.mg-foot [name=generate]').click()
    mission.field('order.side=blue').click()
    mission.button('order.generate').click()
    page.wait_for_function(f'{STATE}.meta.generator')
    window = open_training(mission)
    assert mission.text('training.aim.left', name='Target') in window.inner_text()
