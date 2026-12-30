"""Every search of the page answers to the words of its user: another name, another spelling, a wrong letter; and says what to try."""
import re

import pytest

from user import open_miz


class List:
    """A list with a search, as the Route Planner draws it."""

    def __init__(self, mission, name):
        self.page, self.field = mission.page, mission.field(name)
        self.panel = self.page.locator('.tbm-panel')

    def search(self, words):
        if not self.panel.count():
            self.field.locator('xpath=preceding-sibling::button[contains(@class, "tbm-trigger")]').click()
        self.panel.locator('.tbm-q').fill(words)
        return self.panel.locator('.tbm-opt:not(.tbm-off) .tbm-txt').all_inner_texts()

    def said(self):
        return self.panel.locator('.tbm-msg').inner_text()


class Weapons:
    """The weapons of a pylon, in the window of the loadout."""

    def __init__(self, mission, station):
        self.window = mission.page.locator('.mg-window')
        mission.field('load.open').click()
        self.window.locator(f'[name="cell.{station}"]').click()

    def search(self, words):
        self.window.locator('[name="weapon.search"]').fill(words)
        return self.window.locator('.mg-weapon:not([name="weapon.none"]) > span:first-child').all_inner_texts()

    def said(self):
        return ' '.join(self.window.locator('.mg-point-list > .mg-note').all_inner_texts())


def examples_in(text):
    return re.findall(r'«\s(.+?)\s»', text)


@pytest.mark.parametrize('width, height, touch', [(1440, 900, False), (390, 844, True)])
def test_a_weapon_is_found_as_a_french_ear_writes_it_and_enter_takes_it(new_flight, width, height, touch):
    mission = new_flight(width=width, height=height, touch=touch, type='Mi-24P')
    pylon = Weapons(mission, 1)
    everything = pylon.search('')
    found = pylon.search('Chtourm')
    assert found and all('Shturm' in name for name in found) and len(found) < len(everything)
    assert pylon.said() == ''
    pylon.search('Ataka')
    mission.page.keyboard.press('Enter')
    assert 'Ataka' in pylon.window.locator('.mg-weapon[aria-pressed=true]').inner_text()
    assert 'Ataka' in pylon.window.locator('[name="cell.1"]').get_attribute('aria-label')


def test_a_list_where_nothing_answers_gives_three_words_that_do(new_flight):
    pylon = Weapons(new_flight(), 1)
    assert pylon.search('xylophone') == []
    examples = examples_in(pylon.said())
    assert len(examples) == 3
    box, window = pylon.window.locator('.mg-point-list > .mg-note').bounding_box(), pylon.window.locator('.mg-points').bounding_box()
    assert box['x'] >= window['x'] and box['x'] + box['width'] <= window['x'] + window['width'], 'the sentence is cut'
    for example in examples:
        assert pylon.search(example), example


def test_a_town_has_its_french_name_in_the_order_and_on_the_map(online):
    mission = online().with_terrain()
    mission.start('generate')
    mission.unfold()
    near = List(mission, 'order.near')
    assert near.search('Palmyre')[0] == 'Palmyra'
    near.page.keyboard.press('Enter')
    assert near.field.input_value() == 'Palmyra'
    page = mission.page
    page.locator('.rp-search-btn').click()
    rows = page.locator('#sr-list .sr-row[data-i]')
    for typed, name in (('Palmyre', 'Palmyra'), ('beyrouth', 'Beirut'), ('Hmeimim', 'Bassel Al-Assad'), ('hama', 'Hama')):
        page.locator('#sr-in').fill(typed)
        assert name in rows.first.inner_text(), typed
    page.locator('#sr-in').fill('xylophone')
    assert rows.count() == 0
    said = page.locator('#sr-list .sr-nm')
    assert len(examples_in(said.inner_text())) == 3
    assert said.evaluate('one => one.scrollWidth <= one.clientWidth'), 'the sentence is cut'


def test_a_group_of_the_file_is_found_by_what_its_vehicles_are(online, small_miz):
    mission = online()
    open_miz(mission, small_miz())
    mission.tab('mission')
    search, items = mission.field('search'), mission.page.locator('.mg-panel [data-fold^="file."] .mg-item b')
    search.fill('blindé')
    tanks = items.all_inner_texts()
    assert tanks
    search.fill('xylophone')
    assert items.count() == 0
    mission.page.locator('.mg-panel').get_by_text(mission.text('search.nothingAtAll')).wait_for()
