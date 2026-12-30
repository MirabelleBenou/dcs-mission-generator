"""« Un entraînement », in « Terminer… »: the same flights against another enemy, as a file; the mission that is open does not move."""
import re
import zipfile

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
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
    assert '1 zone' in stays and '1 de tes phrases' in left
    assert {theme: wrong for theme in THEMES if not set_theme(page, theme) and (wrong := page.evaluate(CONTRAST))} == {}


def test_without_a_draw_the_card_says_what_it_waits_for(online):
    mission = online().with_terrain()
    mission.start('blank')
    mission.page.locator('.mg-foot .mg-primary').click()
    card = mission.page.locator('.mg-window .mg-card', has_text=mission.texts['output.training.title'])
    assert mission.texts['output.training.none'] in card.inner_text() and card.evaluate('card => card.tagName') == 'DIV'
