"""Two forces that wait for the players: the page says so before any hour, and the sentence written by hand only offers the other side."""
import pytest


def plain(text):
    return text.replace('\u00a0', ' ').replace('\u202f', ' ')


@pytest.mark.parametrize('language,waits,hour', [('fr', 'Le combat attend l’arrivée d’un vol', 'après le début'),
                                                 ('en', 'The fight waits for a flight to arrive', 'after the start')])
def test_the_result_the_reasons_and_the_briefing_say_first_that_the_fight_waits(online, language, waits, hour):
    mission = online(language=language).with_terrain().draw('APP-1', genre='support')
    mission.unfold()
    drawn = plain(mission.page.locator('[data-fold="mission.draw"]').inner_text())
    assert waits in drawn and hour not in drawn, drawn
    mission.tab('briefing')
    assert waits in plain(mission.page.locator('.mg-briefing').inner_text())


def test_facing_which_group_offers_the_other_side_alone(online):
    mission = online().with_terrain().draw('APP-1', genre='support')
    mission.tab('triggers')
    fight = next(one for one in mission.ask('list_triggers')['sentences'] if one['recipe'] == 'fightWaits')
    mission.field(f'trigger.{fight["id"]}').click()
    sides = {item['id']: item['side'] for item in mission.ask('list_objects', kind='group', limit=200)['items']}
    for field, facing in [('otherId', 'groupId'), ('groupId', 'otherId')]:
        mission.field(f'trigger.{fight["id"]}.{field}').click()
        offered = [side for side, lines in mission.options(f'trigger.{field}').items() if isinstance(lines, dict) and lines]
        other = {'red': 'blue', 'blue': 'red'}[sides[fight['values'][facing]]]
        assert offered == [mission.text(f'side.{other}')], field
