/** Close support, interdiction and air defence: what each one is, told by cases that can be worked out by hand. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runOperation } from '../../../src/core/ops/registry.js';
import { groups } from '../../../src/core/views.js';
import { draw } from '../../../src/engine/draw.js';
import { sees } from '../../../src/engine/heights.js';
import { firstShotAtM, opensAtM, reachM, shortestOnTheMoveM, standsAgainst, strengthOf } from '../../../src/engine/strength.js';
import { flatland } from './flatland.js';
import { EVERYTHING, apply, blank, contents, inSlot, named, orderWith, play, tables } from './mission_kit.js';

const HINDS = { type: 'Mi-24P', count: 4 };
const PHANTOMS = { type: 'F-4E-45MC', count: 2 };
const LIGHTNINGS = { type: 'MiG-21Bis', count: 2 };
const genreOf = (genre, changes = {}) => orderWith({ genre, ...changes });
const drawn = (order, state = blank()) => draw(order, { terrain: flatland, state, tables });
const refusal = (order, state) => drawn(order, state).refused[0];
const fromBlank = (genre, changes) => play(genreOf(genre, changes), flatland);
const metres = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const smokeIn = (state) => runOperation({ state, terrain: null, tables }, 'list_triggers', {}).sentences;
const lock = (g) => ({ op: 'set_group', input: { groupId: g.id, locked: true } });
const seeds = (count) => Array.from({ length: count }, (_, i) => `G${i}`);
const overOf = (state, slot) => inSlot(state, slot)[0].route.find((p) => p.name === 'OBJ').etaS;

/** A group of the enemy, or ours, as a user places one. */
const placed = (side, type, count, pos, route = []) => ({ op: 'add_group', input: {
  side, country: side === 'red' ? 'CJTF Red' : 'CJTF Blue', units: Array.from({ length: count }, () => ({ type })), pos,
  ...(route.length && { route }),
} });

test('each genre has its own objectives: a bridge is no close support, and a genre that does not exist is refused', () => {
  assert.deepEqual(refusal(genreOf('support', { objective: { kind: 'bridge' } })).params, { field: 'objective.kind' });
  assert.deepEqual(refusal(genreOf('strike', { objective: { kind: 'armour' } })).params, { field: 'objective.kind' });
  assert.equal(refusal(genreOf('intercept')).code, 'GENRE_NOT_YET');
});

/** Of the speed that is written, what DCS holds on the roads of a map. */
const HELD_ON_ROAD = { Syria: 0.95, GermanyCW: 0.85 }[flatland.theatre] ?? 0.9;
/** Before the missiles that tanks fire, ours may go to theirs. */
const OF_1970 = { date: '1970-06-15' };

test('close support: the enemy comes to ours or ours go to it, and the smoke marks the one that does not move', () => {
  const stances = seeds(12).flatMap((seed) => [{ seed }, { seed, ...OF_1970 }]).map((changes) => {
    const { result: { summary: { contact, success } }, after } = play(genreOf('support', changes), flatland);
    const [foe, ours] = [named(after, 'OBJ-01'), named(after, 'FRD-01')];
    const [comes, waits] = contact.stance === 'holds' ? [foe, ours] : [ours, foe];
    assert.ok(comes.route.length > 1 && waits.route.length < 2, contact.stance);
    const [{ values }] = smokeIn(after).filter(({ recipe }) => recipe === 'radioCommand');
    assert.deepEqual([values.at.id, values.colour], [waits.id, waits === ours ? 'green' : 'red']);
    assert.equal(success.code, 'FRIENDS_HOLD');
    assert.deepEqual([after.meta.generator.summary.success.groupId, after.meta.generator.summary.success.friendsId], [foe.id, ours.id]);
    return contact.stance;
  });
  assert.deepEqual([...new Set(stances)].sort(), ['advances', 'holds']);
});

/** Do the two forces of a close support have tanks in range of each other as they wake? These fire at once. */
function isInRange(state) {
  const [foe, ours] = ['OBJ-01', 'FRD-01'].map((name) => named(state, name).units);
  return Math.min(...foe.flatMap((a) => ours.map((b) => metres(a, b)))) < firstShotAtM(ours, foe, tables);
}

test('close support: the first shot comes two minutes after the players, or with them, and nobody waits for it on the ground', () => {
  seeds(8).forEach((seed) => {
    const { after: state, result: { summary: { contact, flights: [flight], startUpMin } } } = play(genreOf('support', { seed }), flatland);
    const after = (contact.atS - flight.overS) / 60;
    assert.ok(isInRange(state) ? after >= -1.5 && after <= 0 : after > 1 && after < 4, `${after} min`);
    assert.ok(flight.overS / 60 < startUpMin + flight.minutes / 2 + 3, 'half of its route, the engines, and a few minutes');
  });
});

test('close support: both forces sleep out of range until a flight is near, whatever the hour at which it comes', () => {
  seeds(8).flatMap((seed) => [{ seed }, { seed, ...OF_1970 }]).forEach((changes) => {
    const { result: { summary: { contact, objective } }, after } = play(genreOf('support', changes), flatland);
    const sentences = smokeIn(after).filter(({ recipe }) => recipe === 'fightWaits');
    const [foe, ours] = [named(after, 'OBJ-01'), named(after, 'FRD-01')];
    assert.equal(sentences.length, 1);
    const [{ values, problems }] = sentences, [stands, comes] = contact.stance === 'holds' ? [ours, foe] : [foe, ours];
    assert.deepEqual([values.groupId, values.otherId, values.flights, problems], [stands.id, comes.id, undefined, []]);
    const apart = Math.min(...foe.units.flatMap((a) => ours.units.map((b) => metres(a, b))));
    assert.ok(apart > Math.max(...[foe, ours].map(({ units }) => reachM(units, tables))), `${apart} m: out of range of any weapon`);
    const leastM = isInRange(after) ? 2000 : 4000;
    assert.ok(values.distanceM >= leastM && values.distanceM < metres(objective, inSlot(after, 'flight1')[0]), `${values.distanceM} m`);
    assert.ok(!inSlot(after, 'flight1')[0].route.some((p) => p.type !== 'turningPoint' && metres(p, stands) < values.distanceM));
  });
});

test('close support: the flights of a team that open the way do not wake the fight, those who go over the objective do', () => {
  const flights = [PHANTOMS, { ...PHANTOMS, role: 'cap', crew: 'ai' }, { ...PHANTOMS, role: 'escort', crew: 'ai' }];
  seeds(3).forEach((seed) => {
    const { after, result } = play(genreOf('support', { seed, players: { flights } }), flatland);
    if (!result.summary?.contact) return;
    const [{ values }] = smokeIn(after).filter(({ recipe }) => recipe === 'fightWaits');
    assert.deepEqual(values.flights, inSlot(after, 'flight1').map(({ id }) => id));
  });
});

test('ours never go to weapons that reach further than theirs', () => {
  const stances = seeds(20).flatMap((seed) => ['blue', 'red'].map((side) => {
    const { result: { summary }, after } = play(genreOf('support', { seed, side }), flatland);
    const [foe, ours] = [named(after, 'OBJ-01'), named(after, 'FRD-01')];
    if (summary.contact.stance === 'holds') return 'holds';
    assert.ok(reachM(foe.units, tables) <= shortestOnTheMoveM(ours.units, tables), `${seed} ${side}`);
    return 'advances';
  }));
  assert.ok(stances.includes('holds'));
  const [bmp, bradley] = ['BMP-2', 'M-2 Bradley'].map((type) => [{ type }]);
  assert.deepEqual([opensAtM(bmp, bradley, tables), opensAtM(bradley, bmp, tables)], [4000, 2500], 'as DCS opened fire');
});

test('the smoke is asked for in the language of the order', () => {
  const asked = (lang) => smokeIn(play(genreOf('support', { lang }), flatland).after)[0].values.menuText;
  assert.notEqual(asked('fr'), asked('en'));
});

test('close support has no battery of medium range, even in a hard mission with somebody to hunt it', () => {
  seeds(8).forEach((seed) => {
    const { after } = fromBlank('support', { seed, difficulty: 'hard', players: { flights: [PHANTOMS, PHANTOMS, PHANTOMS] } });
    assert.deepEqual(inSlot(after, 'medium'), []);
  });
});

test('a force is helped as long as it is not outweighed too much', () => {
  const four = Array.from({ length: 4 }, () => ({ type: 'T-55' }));
  const own = strengthOf(four, 'normal', tables);
  assert.ok(strengthOf(four, 'hard', tables) > own, 'better crews are worth more');
  assert.equal(strengthOf([{ type: 'Ural-375' }], 'hard', tables), 0, 'a truck fights nobody');
  assert.deepEqual([1.2, 1.6, 6].map((times) => standsAgainst(own, own * times)), [true, true, false]);
});

test('two places see each other over flat ground, and neither over a rise that we may know badly nor through a hill', () => {
  const over = (heightM) => ({ altitudeM: ({ x }) => (Math.abs(x - 1000) < 200 ? heightM : 0) });
  const [a, b] = [{ x: 0, y: 0 }, { x: 2000, y: 0 }];
  assert.deepEqual([-8, 0, 1, 8, 40].map((heightM) => sees(over(heightM), a, b)), [true, true, false, false, false]);
  assert.ok(sees({}, a, b), 'a map without heights hides nothing');
  const behind = (cover) => ({ ...over(0), ground: ({ x }) => (Math.abs(x - 1000) < 60 ? cover : 'free') });
  assert.deepEqual(['forest', 'town', 'water'].map((cover) => sees(behind(cover), a, b)), [false, false, true]);
});

test('close support around a group of the user: ours that already faces it is the one to help; without any, one is placed', () => {
  const foe = placed('red', 'T-55', 4, { x: 13000, y: 43000 });
  const ours = placed('blue', 'M-60', 3, { x: 15400, y: 43000 });
  const [alone, facing] = [[foe], [foe, ours]].map((batch) => apply(blank(), batch, flatland));
  const order = (state) => genreOf('support', { objective: { groupId: groups(state).find((g) => g.side === 'red').id } });
  const helped = play(order(facing), flatland, facing);
  assert.equal(helped.result.summary.success.friendsId, groups(facing).find((g) => g.side === 'blue').id);
  assert.deepEqual(groups(helped.after).filter((g) => g.meta?.role === 'friendly'), [], 'nobody else is placed');
  assert.ok(helped.result.refused.some((r) => r.code === 'FRIENDS_GONE'), 'they fight from the first minute, and the players are far');
  const { after, result } = play(order(alone), flatland, alone);
  assert.ok(!result.refused.some((r) => r.code === 'FRIENDS_GONE'), 'those that are placed come at the right hour');
  const [friends] = groups(after).filter((g) => g.meta?.role === 'friendly');
  assert.equal(result.summary.objective.why[0].code, 'CHOSEN_BY_YOU');
  const apart = metres(friends.route.at(-1) ?? friends, groups(after).find((g) => g.units[0].type === 'T-55'));
  assert.ok(apart > 1400 && apart < 3200, `${apart}`);
});

test('interdiction: the players meet a column of the user where it will be; one that stands still does not suit', () => {
  const onRoad = { speedKmh: 40, formation: 'On Road' };
  const way = [{ pos: { x: 60000, y: -30000 }, ...onRoad }];
  const both = [placed('red', 'BTR-80', 4, { x: 60000, y: 50000 }, way), placed('red', 'BTR-80', 4, { x: 9000, y: 50000 })];
  const state = apply(blank(), both, flatland);
  const [rolls, stands] = groups(state);
  const { result: { summary } } = play(genreOf('interdiction', { objective: { groupId: rolls.id } }), flatland, state);
  const drivenM = summary.meeting.atS * HELD_ON_ROAD * 40 / 3.6;
  assert.ok(Math.abs(metres(rolls, summary.objective) - drivenM) < 200, 'at what DCS holds of 40 km/h, from its start');
  assert.deepEqual([summary.end.x, summary.end.y].map(Math.round), [60000, -30000]);
  assert.deepEqual(refusal(genreOf('interdiction', { objective: { groupId: stands.id } }), state),
    { role: 'objective', code: 'NOT_FOR_GENRE', params: { groupId: stands.id } });
});

test('interdiction: a column that is at the end of its way before the players is not to be stopped, and nobody says so', () => {
  const short = [{ pos: { x: 60000, y: 44000 }, speedKmh: 40, formation: 'On Road' }];
  const state = apply(blank(), [placed('red', 'BTR-80', 4, { x: 60000, y: 50000 }, short)], flatland);
  const [{ id }] = groups(state);
  const { result: { summary, refused } } = play(genreOf('interdiction', { objective: { groupId: id } }), flatland, state);
  assert.equal(summary.success.code, 'DESTROY_OBJECTIVE');
  assert.ok(refused.some((r) => r.code === 'COLUMN_ARRIVES_FIRST'));
  assert.deepEqual([summary.objective.x, summary.objective.y].map(Math.round), [60000, 44000], 'they go where it halts');
  assert.ok(Math.abs(summary.end.atS - 540 / HELD_ON_ROAD) < 2, 'six kilometres at what DCS holds of 40 km/h');
});

test('interdiction: our troops that stand on every road are not sent the column, and that is said', () => {
  const near = { x: 60000, y: 20000 };
  const rows = [-3, -2, -1, 0, 1, 2, 3].map((i) => i * 9000);
  const everywhere = rows.flatMap((dx) => rows.map((dy) => ({ x: near.x + dx + 300, y: near.y + dy })))
    .filter((p) => flatland.ground(p) === 'free').map((p) => placed('blue', 'M-60', 1, p));
  const state = apply(blank(), everywhere, flatland);
  assert.equal(refusal(genreOf('interdiction', { objective: { kind: 'any', near } }), state).code, 'FRIENDS_ON_THE_WAY');
});

test('interdiction: a column without its escort says why there is none', () => {
  const players = { flights: [{ type: 'Mi-8MT', count: 4 }] };
  const order = genreOf('interdiction', { side: 'red', period: 'coldWar', date: '1965-06-15', players });
  const { result: { refused }, after } = play(order, flatland);
  assert.equal(named(after, 'OBJ-01-AD'), undefined);
  assert.deepEqual(refused.find((r) => r.role === 'escort'), { role: 'escort', code: 'NOT_IN_SERVICE', params: { year: 1965 } });
});

test('close support: each force that is placed has a vehicle that can hit the other', () => {
  const far = ({ type }) => tables.vehicles.types[type].family === 'tank' || /^(BMP|M-2)/.test(type);
  ['1968-06-15', '1985-06-15'].flatMap((date) => ['easy', 'hard'].flatMap((difficulty) => ['blue', 'red']
    .map((side) => ({ date, difficulty, side })))).forEach((changes) => {
    const { after } = play(genreOf('support', { ...changes, objective: { kind: 'mechanised' } }), flatland);
    ['OBJ-01', 'FRD-01'].forEach((name) => assert.ok(named(after, name).units.some(far), JSON.stringify([name, changes])));
  });
});

test('interdiction: a second column in a hard mission alone, and its name does not say that it is a decoy', () => {
  const columns = (difficulty) => {
    const { after } = play(genreOf('interdiction', { difficulty, players: { flights: [HINDS, HINDS] } }), flatland);
    return [named(after, 'OBJ-01'), ...inSlot(after, 'decoy')];
  };
  assert.equal(columns('normal').length, 1);
  const [column, decoy] = columns('hard');
  assert.equal(decoy.name, 'OBJ-02');
  assert.ok(decoy.meta.why.some((w) => w.code === 'DECOY'), 'whoever makes the mission is told');
  assert.ok(metres(decoy, column) > 3000);
});

test('air defence: who hunts radars goes first; without him or a helicopter it is said, and so before his weapons exist', () => {
  const order = (flights, date = '1985-06-15') => genreOf('airDefence', { date, players: { flights } });
  const { after, result: { summary } } = play(order([HINDS, PHANTOMS]), flatland);
  assert.deepEqual(['flight1', 'flight2'].map((slot) => inSlot(after, slot)[0].task), ['CAS', 'SEAD']);
  const phantoms = summary.package.flights.find((f) => f.slot === 'flight2');
  assert.equal(Math.round(overOf(after, 'flight1') - phantoms.onStationS), 720, 'planes and helicopters work together, each in his part');
  const jets = play(order([LIGHTNINGS, PHANTOMS]), flatland).after;
  assert.equal(Math.round(overOf(jets, 'flight1') - overOf(jets, 'flight2')), 360, 'as fast as he is, the other waits');
  const isSaid = (flights, date) => play(order(flights, date), flatland).result.refused.some((r) => r.code === 'NOBODY_HUNTS_RADARS');
  const early = tables.loadouts.types['F-4E-45MC'].filter((l) => l.roles.includes('sead')).map((l) => l.from).sort()[0];
  assert.deepEqual([isSaid([LIGHTNINGS]), isSaid([PHANTOMS]), isSaid([HINDS])], [true, false, false]);
  assert.ok(isSaid([{ type: 'UH-1H', count: 4 }]), 'rockets and machine guns reach no site from afar');
  assert.ok(isSaid([PHANTOMS], `${early - 1}-06-15`), `before ${early}`);
});

test('air defence: a hard site is covered by another system than its own, as long as there is one', () => {
  const asked = { difficulty: 'hard', objective: { kind: 'samSite', sam: 'short' }, players: { flights: [HINDS, HINDS] } };
  const templates = (changes) => {
    const { after } = fromBlank('airDefence', { ...asked, ...changes });
    return ['objective', 'short'].map((slot) => inSlot(after, slot)[0].meta.template);
  };
  const [site, cover] = templates({ side: 'red' });
  assert.notEqual(cover, site);
  assert.deepEqual(templates({ side: 'blue' }), ['east-sa8', 'east-sa8'], 'the East only has one in 1985');
});

test('air defence: what the players tick has its share before the fill, a quarter of the budget at most, and what gave way is said', () => {
  const ticked = { fighters: true, patrols: true };
  const pointsIn = (after, slot) => inSlot(after, slot).reduce((sum, g) => sum + (g.meta.threatPoints ?? 0), 0);
  seeds(8).forEach((seed) => {
    const { after, result: { summary, refused } } = fromBlank('airDefence', { seed, extras: ticked, players: { flights: [HINDS, HINDS] } });
    const [fighters] = inSlot(after, 'fighters');
    assert.ok(fighters && inSlot(after, 'patrol').length, JSON.stringify(refused));
    const share = 2 * fighters.units.length + pointsIn(after, 'patrol') + pointsIn(after, 'convoy');
    assert.ok(share <= summary.budget / 4, `${share} of ${summary.budget}`);
  });
  const small = fromBlank('airDefence', { difficulty: 'easy', extras: ticked, players: { flights: [{ ...HINDS, count: 2 }] } }).result;
  const said = small.refused.find((r) => r.role === 'fighters');
  assert.deepEqual([said.code, said.params.budget], ['SITE_FIRST', small.summary.budget]);
  assert.ok(said.params.points > 0 && said.params.points <= small.summary.budget);
});

test('helicopters come to a site close to the ground, and to nothing else', () => {
  const heights = (genre) => {
    const { route } = inSlot(play(genreOf(genre), flatland).after, 'flight1')[0];
    const over = route.findIndex((p) => p.name === 'OBJ');
    return route.slice(over - 2, over + 2).map((p) => p.altM);
  };
  assert.deepEqual(heights('airDefence'), [100, 30, 30, 30]);
  assert.deepEqual(heights('interdiction'), [100, 100, 100, 100]);
});

test('the hours of a strike count the engines, each flight for itself: nobody waits for the others', () => {
  const players = { flights: [{ type: 'Mi-8MT', count: 2 }, HINDS] };
  const { after, result } = play(genreOf('strike', { objective: { kind: 'depot' }, players }), flatland);
  const [slow, quick] = ['flight1', 'flight2'].map((slot) => inSlot(after, slot)[0].route);
  const engines = ([start, first]) => first.etaS - metres(start, first) / first.speedKmh * 3.6;
  assert.ok(slow[1].timeLocked && quick[1].timeLocked && engines(quick) >= result.summary.startUpMin * 60 - 60);
  assert.ok(engines(slow) > engines(quick) + 60, 'two Mi-8MT take longer than four Mi-24P');
  assert.equal(result.summary.success.code, 'DESTROY_OBJECTIVE');
});

test('ours are a site of their own; locked, they keep the enemy, the smoke and the place; let go, all of it goes', () => {
  const order = genreOf('support', { extras: EVERYTHING });
  const { after, result } = play(order, flatland);
  const locked = apply(after, [lock(named(after, 'FRD-01'))], flatland);
  const [ours, theirs] = ['FRD-01', 'OBJ-01'].map((name) => named(after, name).meta);
  assert.deepEqual([ours.site, ours.slot, ours.role, theirs.site], ['FRD-01', 'friends', 'friendly', 'OBJ-01']);
  const kept = play({ ...order, seed: 'other' }, flatland, locked);
  const isOfContact = (g) => ['OBJ-01', 'FRD-01'].includes(g.meta?.site);
  const site = (state) => contents(state).filter(isOfContact).map(({ name, units }) => ({ name, units }));
  assert.deepEqual(site(kept.after), site(after));
  const inMetres = ({ contact: { x, y, stance, ratio, waits: { drivesS } } }) => (
    { stance, ratio, x: Math.round(x), y: Math.round(y), drivesS });
  assert.deepEqual(inMetres(kept.result.summary), inMetres(result.summary));
  assert.deepEqual(smokeIn(kept.after).map(({ recipe }) => recipe).sort(), ['fightWaits', 'radioCommand']);
  const let_go = play({ ...order, seed: 'other' }, flatland, after);
  assert.equal(smokeIn(let_go.after).length, 2, 'those of the new contact');
  assert.deepEqual(smokeIn(play(genreOf('strike', { objective: { kind: 'depot' } }), flatland, after).after), []);
});

test('another genre is another wish: what the last one struck stays on the map and is no longer the objective', () => {
  const { after } = play(genreOf('interdiction'), flatland);
  const locked = apply(after, [lock(named(after, 'OBJ-01'))], flatland);
  const again = play(genreOf('support'), flatland, locked);
  assert.ok(named(again.after, 'OBJ-01'), 'it stays');
  assert.equal(again.after.meta.objective.group, named(again.after, 'OBJ-02').id);
});

test('every reason, every refusal and every role that a genre gives has its sentence', () => {
  const texts = JSON.parse(readFileSync('src/i18n/fr.json', 'utf8'));
  const has = (key) => assert.ok(Object.keys(texts).some((k) => k === key || k.startsWith(`${key}.`)), key);
  const changes = ['easy', 'normal', 'hard'].flatMap((difficulty) => seeds(4).map((seed) => ({ seed, difficulty })));
  ['support', 'interdiction', 'airDefence'].forEach((genre) => changes.forEach((change) => {
    const { after, result } = fromBlank(genre, { ...change, extras: EVERYTHING, players: { flights: [LIGHTNINGS, HINDS] } });
    groups(after).flatMap((g) => g.meta?.why ?? []).concat(result.summary.objective.why).forEach(({ code }) => has(`why.${code}`));
    result.refused.forEach(({ role, code }) => [`draw.${code}`, `draw.role.${role}`].forEach(has));
  }));
});
