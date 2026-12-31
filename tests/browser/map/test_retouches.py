"""What the trials of 0.7.0 left: a flotilla put on the closest water leaves with its route."""
import pytest

LAND = (40400, 4300)
GROUP = 'east-surface-group'


@pytest.mark.parametrize('far', [LAND])
def test_a_flotilla_put_on_the_closest_water_leaves_with_its_route(desk, far):
    desk.page.evaluate("options => missionGenerator.session.tool.set('template', options)", {'template': GROUP, 'side': 'red'})
    desk.look(far, 13)
    desk.tap(far)
    assert desk.page.evaluate('missionGenerator.session.offer.get()') is not None, desk.message()
    desk.tap_mark('offer')
    [group] = [one for one in desk.groups() if one['category'] == 'ship']
    assert len(group['route']) == 2 and group['route'][1]['speedKmh'] > 0
    desk.page.screenshot(path='/tmp/ret_flotilla.png')
