"""What people found while trying the page, that has no other place: the words, the counts, what a check says when nobody looked."""
import re

import pytest

from checks import CONTRAST, OVERFLOW, THEMES, set_theme
from user import open_miz

HERE = {'x': 40400, 'y': 7600}


def test_the_whole_page_says_vous(online):
    mission = online()
    said = mission.page.evaluate("Object.values(I18N.fr).filter(text => typeof text === 'string')")
    familiar = re.compile(r"\b([Tt]u|[Tt]oi|[Tt]on|[Tt]a|[Tt]es|[Tt]e|[Tt]ouche|[Cc]hoisis|[Gg]lisse)\b(?! de)")
    assert len(said) > 500 and [text for text in said if familiar.search(text)] == []
    assert any(text.startswith('Touchez') for text in said), 'the texts of the map are those of its own page'


def test_a_name_of_the_map_has_no_mark_of_a_program(online):
    mission = online()
    assert mission.page.evaluate("Object.values(TOWNS).flat().filter(([name]) => name.includes('%'))") == []


def test_a_building_put_here_has_its_name_in_the_language_of_the_page_until_it_is_renamed(online):
    mission = online()
    mission.start('blank')
    id = mission.ask('add_static', side='red', country='USSR', type='.Command Center', pos=HERE)['groupId']
    mission.ask('add_static', side='red', country='USSR', type='.Command Center', pos={**HERE, 'x': 41400})
    mission.ask('add_group', side='red', country='USSR', pos={**HERE, 'y': 9600}, units=[{'type': 'S-200_Launcher'}])
    mission.tab('mission')
    titles = mission.page.locator('.mg-item b')
    assert sorted(titles.all_inner_texts()) == ['Centre de commandement', 'Centre de commandement', 'Lanceur S-200 (SA-5)']
    assert sorted(mission.page.locator('.mg-item small').all_inner_texts()) == [
        '1 × Centre de commandement', '1 × Lanceur S-200 (SA-5)', 'n° 1 · 1 × Centre de commandement']
    mission.run('set_group', {'groupId': id, 'name': 'PC Nord'})
    assert [title.removesuffix(' ✎') for title in sorted(titles.all_inner_texts())] == [
        'Centre de commandement', 'Lanceur S-200 (SA-5)', 'PC Nord']


@pytest.mark.parametrize('width', [390, 768, 1440])
def test_the_name_of_a_unit_is_never_cut(online, width):
    mission = online(width, 900).with_terrain()
    mission.start('blank')
    types = [{'type': name} for name in ('SA-11 Buk CC 9S470M1', 'generator_5i57', 'T-55', 'SA-11 Buk SR 9S18M1', 'Ural-375 PBU', 'T-55')]
    id = mission.ask('add_group', side='red', country='USSR', pos=HERE, units=types)['groupId']
    mission.select('group', id)
    mission.edit()
    mission.tab('mission')
    mission.unfold()
    for theme in THEMES:
        set_theme(mission.page, theme)
        assert mission.page.evaluate(OVERFLOW) == [], theme
    assert mission.page.locator('.mg-units button').count() == len(types)


def test_the_list_counts_what_it_shows(online):
    mission = online().with_terrain().draw('TIR-1')
    page = mission.page
    lines = page.locator('.mg-panel .mg-item').count() - page.evaluate('missionGenerator.store.state.meta.targets.length')
    total = mission.ask('list_objects', kind='group', limit=1)['total']
    assert lines < total
    page.locator('.mg-foot .mg-primary').click()
    assert mission.text('count.groups.other', n=total) in page.locator('.mg-window').inner_text()


def test_what_nobody_could_look_at_is_not_good(online, small_miz):
    mission = online()
    open_miz(mission, small_miz('Ailleurs', theatre='Caucasus'))
    page = mission.page
    head = page.locator('.mg-section', has_text=mission.text('mission.checks')).first
    checks = mission.ask('check_mission')
    assert len(checks['notLooked']) > 10
    mission.unfold()
    assert mission.text('check.unlooked.other', n=len(checks['notLooked'])) in head.inner_text()
    assert page.locator('.mg-unlooked').count() == len(checks['notLooked'])
    assert mission.text('check.notLooked.noTerrain') in head.inner_text()
    good = page.locator('.mg-checks li:not(.mg-unlooked):not(.mg-wrong)').count()
    assert mission.text('check.allGood', good=good) in head.inner_text() or good == 0


def test_what_is_wrong_can_be_read_in_every_theme(online):
    mission = online()
    page = mission.page
    mission.start('blank')
    for _ in range(2):                                            # one on the other
        id = mission.ask('add_group', side='red', country='USSR', pos=HERE, units=[{'type': 'T-55'}])['groupId']
    mission.tab('mission')
    mission.unfold()
    assert page.locator('.mg-checks .mg-wrong').count() > 0

    def measured():
        return {theme: found for theme in THEMES if not set_theme(page, theme) and (found := page.evaluate(CONTRAST))}
    assert measured() == {}
    page.locator('.mg-foot .mg-primary').click()
    assert measured() == {}
    page.keyboard.press('Escape')
    mission.select('group', id)
    mission.edit()
    mission.fill('group.name', '')                                # a refusal under its field
    assert page.locator('.mg-refusal:visible').count() == 1 and measured() == {}


def test_who_names_a_group_is_said_before_it_goes_away(online, small_miz):
    mission = online()
    open_miz(mission, small_miz())
    references = {item['id']: mission.ask('find_references', ref={'kind': 'group', 'id': item['id']})['references']
                  for item in mission.ask('list_objects', kind='group', limit=200)['items']}
    id, named = next((id, found) for id, found in references.items() if any(ref['breaks'] and ref['by']['name'] for ref in found))
    mission.select('group', id)
    mission.edit()
    mission.in_panel('group.delete').click()
    said = mission.page.locator('#ui-confirm').inner_text()
    assert all(ref['by']['name'] in said for ref in named if ref['breaks'])


def test_points_shown_elsewhere_are_information_and_say_that_nothing_is_to_be_done(online):
    mission = online().with_terrain()
    for seed in ('TIR-3', 'TIR-4', 'TIR-5'):
        mission.draw(seed) if seed == 'TIR-3' else mission.button('order.again').click()
        mission.tab('briefing')
        information = mission.page.locator('.mg-informations li')
        if information.count():
            break
        mission.tab('mission')
    assert 'Rien à faire' in information.first.inner_text() and mission.page.locator('.mg-warnings').count() == 0


def test_the_panels_speak_the_units_of_the_display_menu(online):
    mission = online()
    mission.start('blank')
    id = mission.ask('add_flight', side='blue', country='USA', type='UH-1H', count=1, player=False, start='air', pos=HERE,
                     route=[{'pos': {'x': 60400, 'y': 7600}, 'altM': 305, 'speedKmh': 185.2}])['groupId']
    mission.select('group', id)
    mission.tab('mission')
    mission.unfold()
    page = mission.page
    page.evaluate("missionGenerator.show('mission')")
    page.locator('#btn-display').click()
    page.locator('[data-un=nm]').click()
    page.locator('[data-un=ft]').click()
    page.keyboard.press('Escape')
    assert mission.field('point.1.speed').input_value() == '100' and mission.field('point.1.alt').input_value() == '1001'
    mission.fill('point.1.speed', 90)
    mission.fill('point.1.alt', 2000)
    point = mission.group(id)['route'][1]
    assert point['speedKmh'] == pytest.approx(166.68, abs=.1) and point['altM'] == pytest.approx(609.6, abs=.1)
