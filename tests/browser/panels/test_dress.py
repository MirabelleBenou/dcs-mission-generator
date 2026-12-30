"""How the page is dressed, in the eight themes: its fonts, what is chosen, the edges, the titles, the rounding, the scroll bars."""
import re

import pytest

from checks import CHOSEN, EDGES, THEMES, set_theme
from test_looks import screens

HEAD, KIND, LOCK = '.mg-list-head', '.mg-part h3', '.mg-set-line > [name^="lock."]'
UNDO = '.mg-commands [name=undo]'


def in_each_theme(page, script):
    found = {}
    for theme in THEMES:
        set_theme(page, theme)
        found[theme] = page.evaluate(script)
    return found


def test_every_font_that_a_theme_names_is_in_the_page(online):
    mission = online()
    missing = in_each_theme(mission.page, """async () => {
      const style = getComputedStyle(document.body), named = ['stencil', 'typewriter', 'condensed', 'ui', 'mono']
        .map(name => style.getPropertyValue(`--f-${name}`).split(',')[0].replaceAll(/['"]/g, '').trim());
      const out = [];
      for (const family of new Set(named)) {
        const faces = [...document.fonts].filter(face => face.family.replaceAll(/['"]/g, '') === family);
        const loaded = await Promise.all(faces.map(face => face.load().then(() => true, () => false)));
        if (!loaded.length || loaded.includes(false)) out.push(family);
      }
      return out;
    }""")
    assert missing == {theme: [] for theme in THEMES}


def test_what_is_chosen_is_seen_and_a_command_has_an_edge_everywhere(online):
    mission = online(1440, 900).with_terrain().draw('TIR-3', fighters=True, friendly=True)
    wrong = {}
    for screen in screens(mission):
        for theme in THEMES:
            set_theme(mission.page, theme)
            for found in mission.page.evaluate(CHOSEN) + mission.page.evaluate(EDGES):
                wrong.setdefault(found, []).append(f'{theme}, {screen}')
    assert not wrong, '\n'.join(f'{found}: {len(places)} times, first in {places[0]}' for found, places in wrong.items())


def test_a_title_is_never_paler_than_what_it_announces(online):
    mission = online(1440, 900).with_terrain().draw('TIR-1')
    colour = "([title, text]) => [title, text].map(e => getComputedStyle(document.querySelector(e)).color)"
    for theme in THEMES:
        set_theme(mission.page, theme)
        title, text = mission.page.evaluate(colour, [KIND, '.mg-item b'])
        assert title == text, theme
    mission.tab('briefing')
    accent = "getComputedStyle(document.querySelector('.mg-tabs [aria-selected=true]')).borderBottomColor"
    title = "(({ color, fontWeight }) => [color, fontWeight])(getComputedStyle(document.querySelector('.mg-briefing h3')))"
    assert in_each_theme(mission.page, title) == {theme: [colour, '700'] for theme, colour in in_each_theme(mission.page, accent).items()}


def test_one_rounding_a_theme_and_the_scroll_bars_in_its_colours(online):
    mission = online(1440, 900).with_terrain().draw('TIR-1')
    page = mission.page
    mission.unfold()
    mission.in_panel('list.changeOrder').click()
    mission.unfold()
    kinds = '#mg :is(.mg-button, .mg-card, .mg-segmented, .mg-genres button), .mg-commands .mg-button'
    rounded = in_each_theme(page, f"[...new Set([...document.querySelectorAll('{kinds}')].map(e => getComputedStyle(e).borderRadius))]")
    assert rounded == {theme: ['4px' if theme.startswith('cartes') else '2px'] for theme in THEMES}
    bars = in_each_theme(page, """[...document.querySelectorAll('body *')].filter(e => {
      const { overflowX, overflowY, scrollbarColor } = getComputedStyle(e);
      return /auto|scroll/.test(overflowX + overflowY) && scrollbarColor === 'auto'
        && getComputedStyle(e, '::-webkit-scrollbar').width === 'auto' && !e.matches('.toolbar');
    }).map(e => `${e.tagName} ${e.id} ${e.className}`)""")
    assert bars == {theme: [] for theme in THEMES}


def test_the_list_is_high_and_the_draw_is_one_section_folded(online):
    mission = online(1440, 900).with_terrain().draw('TIR-1')
    page = mission.page
    for theme in THEMES:
        set_theme(page, theme)
        assert page.locator(HEAD).bounding_box()['y'] <= 352, theme
    assert page.locator('.mg-level').count() == 1 and not page.locator('.mg-level').is_visible()
    assert mission.text('level.normal').lower() in page.locator('[data-fold="mission.draw"] .ui-sum').inner_text()
    mission.fold('mission.draw')
    assert mission.button('list.harder').is_visible()
    groups = page.evaluate("missionGenerator.store.run('list_objects', { kind: 'group', limit: 200 }).items.length")
    assert page.locator(f'{HEAD} b').inner_text().startswith(f'{groups} ')


def test_an_open_padlock_is_there_under_the_mouse_or_for_the_chosen_group(online):
    mission = online(1440, 900).with_terrain().draw('TIR-1')
    page = mission.page
    page.mouse.move(1200, 450)
    line = page.locator('.mg-set-line').first
    seen = lambda: line.locator('[name^="lock."]').evaluate('e => getComputedStyle(e).opacity')
    assert seen() == '0'
    line.hover()
    assert seen() == '1'
    line.locator('[name^="lock."]').click()
    page.mouse.move(1200, 450)
    assert seen() == '1', 'a closed one is always there'


def test_on_a_phone_undo_comes_with_editing_and_the_padlock_with_the_chosen_group(online):
    mission = online(390, 844, touch=True).with_terrain().draw('TIR-1')
    page = mission.page
    assert not page.locator(LOCK).first.is_visible()
    page.locator('.mg-set-line .mg-item').first.tap()
    mission.tab('map')
    mission.tab('mission')
    mission.select_nothing()
    mission.tab('map')
    assert not page.locator(UNDO).is_visible()
    mission.edit()
    assert page.locator(UNDO).is_visible()


@pytest.mark.parametrize('id', ['unit', 'template', 'flight'])
def test_an_empty_map_offers_three_things_to_put_on_it(online, id):
    mission = online(1440, 900).with_terrain()
    page = mission.page
    mission.start('blank')
    assert page.locator('.mg-list .mg-card').count() == 3 and not page.locator('.mg-list [data-fold]').count()
    page.locator(f'.mg-list [name="first.{id}"]').click()
    assert page.evaluate('missionGenerator.session.tool.get().name') == id
    assert page.locator('.mg-tools').is_visible() and page.locator('.mg-window').count() == (id == 'template')


@pytest.mark.parametrize('width, touch', [(1440, False), (390, True)])
def test_the_threats_are_in_columns_and_each_is_still_a_sentence_to_correct(online, width, touch):
    mission = online(width, 900 if width > 1000 else 844, touch=touch).with_terrain().draw('TIR-1')
    page = mission.page
    mission.tab('briefing')
    line = page.locator('.mg-threats tbody', has=page.locator('.mg-line', has_text='SA-8'))
    row = line.locator('tr')
    assert re.search(r'\d\skm', row.locator('.mg-reach').inner_text()) and '37S' in row.locator('.mg-place').inner_text()
    assert page.locator('.mg-threats thead').evaluate('e => e.offsetHeight > 1') == (width > 1000)
    row.locator('.mg-place').click()
    field = page.locator('.mg-threats textarea')
    assert field.input_value().startswith('Site SA-8')
    field.press('Escape')
    assert line.locator('.mg-line').evaluate('e => e === document.activeElement')
    line.locator('.mg-line').press('Enter')
    field.fill('Un SA-8 au nord.')
    page.locator('.mg-threats').get_by_role('button', name=mission.text('briefing.save')).click()
    assert page.locator('.mg-corrected .mg-line').inner_text() == 'Un SA-8 au nord.' and not line.count()
    assert 'Un SA-8 au nord.' in page.evaluate("Object.values(missionGenerator.store.state.meta.briefing).map(({ text }) => text)")
