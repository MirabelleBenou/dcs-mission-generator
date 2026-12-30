"""The drawing on a narrow screen and the tabs beside it, and where the flights of the AI are listed."""
import pytest

from user import draw_together

PANEL = "(document.querySelector('#panel').getBoundingClientRect().height)"
IN_FULL = "document.body.classList.contains('rp-mapfull')"


@pytest.mark.parametrize('width, height', [(390, 844), (768, 1024)])
def test_another_tab_takes_the_panel_back_from_the_drawing_and_the_map_gives_it_again(online, width, height):
    mission = online(width, height, touch=True).with_terrain().draw()
    page = mission.page
    tab = lambda name: page.locator(f'[data-tab={name}]:visible').tap()
    tab('map')
    page.locator('#tapmode [data-tap=draw]').tap()
    page.wait_for_function(IN_FULL)
    for name in ('mission', 'triggers', 'settings', 'briefing'):
        tab(name)
        page.wait_for_function(f'!{IN_FULL} && {PANEL} > 200')
        assert page.locator('#mg .mg-panel h2').first.is_visible(), name
        assert not page.locator('#dr-bar').is_visible(), name
        tab('map')
        page.wait_for_function(IN_FULL)
        assert page.locator('#dr-bar').is_visible(), name


def test_the_flights_that_the_draw_gave_the_ai_are_with_the_flights_after_those_of_the_pilots(online):
    mission = draw_together(online(1440, 900).with_terrain())
    flights = mission.ask('list_objects', kind='group', limit=200)['items']
    drawn = [group for group in (mission.group(item['id']) for item in flights)
             if (group.get('meta') or {}).get('role') == 'flight']
    ai = [group for group in drawn if not group['players']]
    assert ai and len(drawn) > len(ai)
    mission.tab('mission')
    part = lambda key: mission.page.locator('#mg .mg-part', has=mission.page.locator('h3', has_text=mission.text(key)))
    lines = part('list.flights').locator('.mg-item small').all_inner_texts()
    assert len(lines) == len(drawn)
    ai_mark = mission.text('order.crew.ai') + ' · '
    # what serves a flight is under it, and says so first
    served = next(group['name'] for group in drawn if group['players'])
    assert [line.split(' · ')[0] for line in lines[1:3]] == [mission.text(f'serves.{role}', name=served) for role in ('cap', 'sead')]
    assert [ai_mark in line for line in lines] == [False] * (len(drawn) - len(ai)) + [True] * len(ai)
    assert not part('list.role.placed').count()
