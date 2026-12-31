"""The page as it is delivered: it opens anywhere, holds in every width and theme, speaks both languages, answers to keys and fingers."""
import json

import pytest

from checks import CONTRAST, OVERFLOW, SMALL_TARGETS, THEMES, set_theme
from common import ROOT

TEXTS = {code: json.loads((ROOT / 'src' / 'i18n' / f'{code}.json').read_text(encoding='utf-8')) for code in ('fr', 'en')}
WIDTHS = {360: 740, 768: 1024, 1024: 768, 1440: 900, 1920: 1080}


def start_blank(page):
    page.get_by_role('button', name=TEXTS[page.evaluate('document.documentElement.lang')]['start.blank.title']).click()


def show(page, tab):
    page.locator(f'[data-tab={tab}]:visible').click()


def every_screen(page):
    """Goes through the screens, and says the name of each once it is shown."""
    narrow = page.viewport_size['width'] < 1024
    yield 'home'
    start_blank(page)
    yield 'editing'
    for tab in ('triggers', 'settings', 'briefing', 'mission'):
        show(page, tab)
        yield tab
    page.locator('.mg-foot .mg-primary').click()
    yield 'finish'
    page.keyboard.press('Escape')
    if narrow:
        show(page, 'map')


@pytest.mark.parametrize('from_server', [False, True], ids=['file', 'http'])
def test_the_page_opens_on_syria_and_says_that_the_background_is_missing(open_page, server, from_server):
    page = open_page(address=server if from_server else None)
    assert page.title() == 'Mission Generator'
    assert page.evaluate('[RPMM.state().theatre, document.querySelectorAll("#theatre option:enabled").length]') == ['Syria', 12]
    centre = page.evaluate('RPMM.map().getCenter()')
    assert 33 < centre['lat'] < 37.5 and 32 < centre['lng'] < 41
    page.locator('#fallback', has_text='grille seule').wait_for()
    assert page.locator('.mg-notice', has_text=TEXTS['fr']['inDcs.opened.title']).is_visible()


def test_the_settings_kept_on_the_device_are_our_own(open_page, server):
    page = open_page(theme='cartes-nuit', address=server)
    page.locator('#btn-lang').click()
    keys = [item['name'] for origin in page.context.storage_state()['origins'] for item in origin['localStorage']]
    assert 'lang_v1' in keys and len(keys) > 1 and all(key.startswith('mg.') or key == 'lang_v1' for key in keys)
    page.reload()
    page.wait_for_function('window.missionGenerator')
    assert page.evaluate('document.body.dataset.theme') == 'cartes-nuit'


@pytest.mark.parametrize('language', ['fr', 'en'])
@pytest.mark.parametrize('width', WIDTHS)
def test_nothing_overflows_and_every_text_is_readable(open_page, width, language):
    page = open_page(width, WIDTHS[width], language)
    wrong = {}
    for screen in every_screen(page):
        for theme in THEMES:
            set_theme(page, theme)
            found = page.evaluate(OVERFLOW) + page.evaluate(CONTRAST)
            if found:
                wrong[f'{screen}, {theme}'] = found
    assert wrong == {}


@pytest.mark.parametrize('width', [360, 1024])
def test_a_finger_has_44_pixels_everywhere(open_page, width):
    page = open_page(width, WIDTHS[width], touch=True)
    assert {screen: small for screen in every_screen(page) if (small := page.evaluate(SMALL_TARGETS))} == {}


def test_the_language_changes_everywhere_at_once(open_page):
    page = open_page(language='en')
    assert page.locator('.mg-home h2').inner_text() == TEXTS['en']['home.title']
    for _screen in every_screen(page):
        pass
    page.locator('#btn-lang').click()
    assert page.locator('.mg-heading h2').inner_text() == TEXTS['fr']['mission.unnamed']
    assert page.locator('#tapmode [data-tap=wp]').inner_text().lower() == TEXTS['fr']['mode.edit'].lower()
    assert page.locator('.mg-tool-row button').all_inner_texts() == [TEXTS['fr'][f'tool.{k}'] for k in
                                                                      ('choose', 'unit', 'template', 'building', 'target', 'flight')]
    assert page.locator('.tb-brand-sub').inner_text() == TEXTS['fr']['page.subtitle']


def test_what_is_not_there_yet_is_not_a_button_and_says_when_it_comes(open_page):
    page = open_page()
    page.get_by_role('button', name=TEXTS['fr']['start.generate.title']).click()
    genres = page.locator('.mg-genres')                     # the four of them are there: each can be chosen, none is announced
    assert genres.get_by_role('radio').count() == 4 and genres.locator('.mg-planned').count() == 0
    page.locator('#tapmode [data-tap=wp]').click()          # editing without a mission starts an empty one
    assert page.locator('.mg-heading h2').inner_text() == TEXTS['fr']['mission.unnamed']
    show(page, 'triggers')
    assert page.locator('.mg-panel .mg-planned').count() == 0 and page.locator('.mg-panel [name="triggers.add"]').is_visible()
    page.mouse.click(900, 400)
    assert page.evaluate('RPMM.state().points') == []       # a tap never adds a point to the route of the Route Planner


def test_the_editing_bar_is_there_in_edit_mode_only_and_folds(open_page):
    page = open_page()
    start_blank(page)
    bar = page.locator('.mg-tools')
    page.wait_for_function("""document.querySelector('.leaflet-bottom').getBoundingClientRect().bottom
      <= document.querySelector('.mg-tools').getBoundingClientRect().top""")      # the credits of the map stay in sight
    page.get_by_role('button', name=TEXTS['fr']['tools.fold']).click()
    assert not page.locator('.mg-tool-options').is_visible()
    page.locator('#tapmode [data-tap=draw]').click()
    assert not bar.is_visible()
    page.locator('#tapmode [data-tap=wp]').click()
    assert bar.is_visible() and not page.locator('.mg-tool-options').is_visible()


def test_the_tabs_and_the_window_follow_the_keyboard(open_page):
    page = open_page()
    start_blank(page)
    page.locator('.mg-tabs [data-tab=mission]').focus()
    chosen = lambda: page.evaluate("[document.activeElement.dataset.tab, document.activeElement.getAttribute('aria-selected')]")
    for key, tab in (('ArrowRight', 'triggers'), ('End', 'briefing'), ('ArrowRight', 'mission'), ('ArrowLeft', 'briefing'),
                     ('Home', 'mission')):
        page.keyboard.press(key)
        assert chosen() == [tab, 'true']
    into = "document.activeElement.closest('.mg-panel') !== null"
    for _ in range(5):                                      # what the page has to say of the terrain comes first
        page.keyboard.press('Tab')
        if page.evaluate(into):
            break
    assert page.evaluate(into)
    page.locator('.mg-foot .mg-primary').focus()
    page.keyboard.press('Enter')
    window = page.locator('.mg-window')
    for _ in range(5):
        page.keyboard.press('Tab')
        assert page.evaluate("document.activeElement.closest('.mg-window') !== null")
    page.keyboard.press('Escape')
    assert window.count() == 0 and page.evaluate("document.activeElement.closest('.mg-foot') !== null")


def test_a_section_folds_shows_it_and_stays_folded(open_page):
    page = open_page()
    start_blank(page)
    show(page, 'settings')
    # those of the panel: what one of them holds folds by itself
    heads = page.locator('.mg-section:not(.mg-section .mg-section) > .ui-fa-box .ui-fold-head')
    state = lambda: [head.get_attribute('aria-expanded') for head in heads.all()]
    before = state()
    heads.first.click()
    assert state() == ['false', *before[1:]] and page.locator('.mg-section-body:visible').count() == before.count('true') - 1
    page.locator('.mg-section .ui-foldic').first.click()
    assert set(state()) == {'false'}
    page.reload()
    page.wait_for_function('window.missionGenerator')
    start_blank(page)
    show(page, 'settings')
    assert set(state()) == {'false'}
    page.locator('.mg-section .ui-foldic').last.click()
    assert set(state()) == {'true'}


def test_on_a_narrow_screen_the_map_is_a_tab(open_page):
    page = open_page(390, 844)
    assert not page.locator('#map').is_visible() and page.locator('.mg-bottom button').count() == 5
    show(page, 'map')
    assert page.locator('#map').is_visible() and not page.locator('.mg-home').is_visible()
    size = page.evaluate('[RPMM.map().getSize().x, RPMM.map().getSize().y]')
    assert size == [390, 844 - 60 - 60]
    page.set_viewport_size({'width': 1280, 'height': 800})
    assert page.locator('#map').is_visible() and page.locator('.mg-home').is_visible() and not page.locator('.mg-bottom').is_visible()


RUN = "([op, input, label]) => missionGenerator.session.run(op, input, label).ok"


def test_undo_and_redo_follow_the_store(open_page):
    page = open_page()
    undo, redo = page.locator('.mg-commands .mg-button').nth(1), page.locator('.mg-commands .mg-button').nth(2)
    start_blank(page)
    assert undo.is_disabled() and redo.is_disabled()
    assert page.evaluate(RUN, ['set_briefing', {'title': 'Un'}, 'Poser <b>un</b> char'])
    assert undo.is_enabled() and redo.is_disabled() and undo.get_attribute('title') == 'Annuler\u00a0: Poser <b>un</b> char'
    undo.click()
    assert undo.is_disabled() and redo.is_enabled()
    page.keyboard.press('Control+Shift+Z')
    assert undo.is_enabled()
    page.keyboard.press('Control+z')
    assert redo.is_enabled()
    page.keyboard.press('Control+y')
    assert undo.is_enabled() and page.locator('.mg-heading h2').inner_text() == 'Un'
