"""A flight for the tests of what it carries, and what its file says of it."""

ROUTE = [{'pos': {'x': 40400, 'y': 7600}}, {'pos': {'x': 60400, 'y': 17600}}]


def put_flight(mission, **more):
    """Two Mi-24P of players on the parking of the closest airfield."""
    given = {'side': 'blue', 'country': 'CJTF Blue', 'type': 'Mi-24P', 'count': 2, 'player': True, 'start': 'parkingCold', 'route': ROUTE,
             **more}
    if given['start'].startswith('parking'):
        given['airbaseId'] = mission.base
    return mission.ask('add_flight', **given)['groupId']


def payloads(mission):
    return [{key: value for key, value in load.items() if key != 'unitId'} for load in
            mission.ask('get_object', ref={'kind': 'group', 'id': mission.id}, parts=['payload'])['object']['payload']]


def numbered(table):
    """A Lua table comes as a list when its numbers follow each other from 1."""
    return {str(i): value for i, value in enumerate(table, 1)} if isinstance(table, list) else table


def weapons(mission):
    return [{station: weapon['CLSID'] for station, weapon in numbered(load['pylons']).items()} for load in payloads(mission)]
