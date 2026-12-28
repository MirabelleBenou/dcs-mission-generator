"""A Ready Room that is not one: it answers as the contract says, field by field, and remembers what it was asked and given."""
import datetime
import json
import re
import uuid
from urllib.parse import parse_qs, unquote, urlsplit

HOST = 'http://rr.test'
HERE = HOST + '/outils/mission-generator/'
EVENT, DAY = '7c1f0c52-6a0e-4b7e-9f0e-2f1f5f0a9d11', '2027-01-06'
ASKED = f'?event={EVENT}&occ={DAY}'
PLACE = f'/api/events/{EVENT}/occurrences/{DAY}'
# the example of the contract, but for the map: ours has a terrain
EXAMPLE = {
    'format': 'dcs-mission-context-v1', 'event_id': EVENT, 'occ_date': DAY, 'titre': 'Fulda, deuxième soir', 'type': 'mission',
    'debut': '2027-01-06T20:00:00+00:00', 'duree_min': 120, 'theatre': 'Syria', 'map_name': 'Syria',
    'inscrits': [
        {'nom': 'Pilote 1', 'etat': 'present', 'moi': True, 'escadrille': {'designation': 'ALPHA-1', 'callsign': 'Exemple'},
         'types': ['Mi-24P']},
        {'nom': 'Pilote 3', 'etat': 'present', 'moi': False, 'escadrille': {'designation': 'ALPHA-1', 'callsign': 'Exemple'}, 'types': []},
        {'nom': 'Pilote 2', 'etat': 'maybe', 'moi': False, 'escadrille': None, 'types': []}],
    'mon_travail': None, 'peut_deposer': True,
}
WING = {
    'configSchemaVersion': 1, 'managedBy': 'Ready Room', 'wing': {'id': 'exemple', 'shortName': 'EX', 'logo': 'data:image/png;base64,AA=='},
    'squadrons': [{'id': 'alpha', 'name': 'Alpha', 'nickname': None, 'callsign': 'Exemple', 'aircraft': ['Mi-24P']}],
    'liveries': [{'name': 'Exemple rouge', 'aircraft': ['Mi-24P']}, {'name': 'AF USSR', 'aircraft': ['Mi-24P']}],
    'defaultLiveries': {'Mi-24P': 'AF USSR'},
}
FORMATS = {'travail': ['dcs-mission-plan-work-v1'], 'paquet': ['dcs-flight-package-v1', 'dcs-flight-package-v2'],
           'calque': ['dcs-layers-v1']}
FULL = 30


def days_from_now(days):
    return datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=days)


class ReadyRoom:
    """`fails`: what a question gets in the place of its answer, by its last word ('contexte', 'depots', 'POST', 'PUT', 'events',
    'wing-config.json'): a status, or 0 for a line that is cut."""

    def __init__(self, page, wing=WING, **changes):
        self.page, self.wing = page, wing
        self.said, self.deposits, self.fails, self.requests = {**EXAMPLE, **changes}, [], {}, []
        self.events = []

    def serve(self, context):
        context.route(HOST + '/**', self.answer)

    def asked(self, word=''):
        """What the page asked of the Ready Room, but for itself."""
        return [f'{method} {address}' for method, address in self.requests if word in address]

    def deposit(self, kind, name, mine=True, content='{}'):
        self.deposits.append({'id': str(uuid.uuid4()), 'kind': kind, 'nom': name, 'format': FORMATS.get(kind, [''])[0],
                              'par': {'profile_id': 'x', 'nom': 'Pilote 1' if mine else 'Pilote 3'}, 'le': '2027-01-02T18:12:00+00:00',
                              'taille': len(content), 'sha256': '0' * 64, 'mien': mine, 'peut_retirer': mine, 'content': content})
        return self.deposits[-1]

    def answer(self, route):
        """Itself, Mission Plan beside it, and the questions."""
        request = route.request
        parts, method = urlsplit(request.url), request.method
        if parts.path.rstrip('/') == '/outils/mission-generator':
            return route.fulfill(body=self.page, content_type='text/html; charset=utf-8')
        if parts.path == '/outils/mission-plan/':
            return route.fulfill(body='<title>Mission Plan</title>', content_type='text/html')
        self.requests.append((method, parts.path + ('?' + parts.query if parts.query else '')))
        word = method if method != 'GET' else parts.path.split('/')[-1]
        status = self.fails.get(word)
        if status == 0:
            return route.abort()
        status, value = (status, {'detail': 'non'}) if status else self.answer_to(method, parts.path, parse_qs(parts.query), request)
        return route.fulfill(status=status, body=json.dumps(value), content_type='application/json', headers={'Cache-Control': 'no-store'})

    def answer_to(self, method, path, query, request):
        if path == '/outils/wing-config.json':
            return (200, self.wing) if self.wing else (404, {})
        if path == '/api/events':
            first, last = (datetime.date.fromisoformat(query[name][0]) for name in ('from', 'to'))
            return (200, self.events) if 0 <= (last - first).days <= 120 else (400, {})
        if path == PLACE + '/contexte':
            mine = [one for one in self.deposits if one['kind'] == 'travail' and one['mien']]
            work = {'mon_travail': {name: mine[0][name] for name in ('id', 'nom', 'le')}} if mine else {}
            return 200, {**self.said, **work}
        if path == PLACE + '/depots' and method == 'GET':
            if not self.said['peut_deposer']:
                return 403, {}
            return 200, {'depots': [{name: value for name, value in one.items() if name != 'content'} for one in self.deposits],
                         'lecteur': True}
        if path == PLACE + '/depots' and method == 'POST':
            return self.add(query, request)
        found = re.fullmatch(r'/api/depots/(.+)', path)
        old = next((one for one in self.deposits if found and one['id'] == unquote(found[1]) and one['mien']), None)
        if method == 'PUT' and old:
            status = self.check(old['kind'], query, request)
            if status == 200:
                old.update(nom=query['nom'][0], content=request.post_data)
            return status, {'id': old['id'], 'sha256': old['sha256']}
        return 404, {}

    def check(self, kind, query, request):
        body = request.post_data_buffer or b''
        if not self.said['peut_deposer']:
            return 403
        if len(body) > 10 * 1024 * 1024:
            return 413
        if not 1 <= len(query.get('nom', [''])[0]) <= 120:
            return 422
        if kind == 'mission':
            return 200 if self.said.get('peut_deposer_mission') and body[:2] == b'PK' else 422
        try:
            return 200 if json.loads(body)['format'] in FORMATS[kind] else 422
        except (ValueError, KeyError):
            return 422

    def add(self, query, request):
        kind, name = query['kind'][0], query.get('nom', [''])[0]
        status = self.check(kind, query, request)
        if status != 200:
            return status, {}
        mine = [one for one in self.deposits if one['kind'] == kind and one['mien']]
        if kind in ('travail', 'mission') and mine:
            mine[0].update(nom=name, content=request.post_data_buffer)
            return 200, {'id': mine[0]['id'], 'sha256': '0' * 64}
        if kind in ('paquet', 'calque') and sum(one['kind'] in ('paquet', 'calque') for one in self.deposits) >= FULL:
            return 409, {}
        return 201, {'id': self.deposit(kind, name, content=request.post_data_buffer)['id'], 'sha256': '0' * 64}
