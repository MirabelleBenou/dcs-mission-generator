/** A pad in the field: helicopters in the grass around it, and the tents, the stores and the men of those who serve it. */
import { isLife } from '../../core/life.js';
import { groups } from '../../core/views.js';
import { isPad } from '../pads.js';
import { distance } from '../../core/geo.js';
import { pick } from '../random.js';
import { campsBeside, isFurnished, layAround, operationsOf, piecesOf } from './camps.js';
import { roomAround } from './room.js';
import { aircraftOf, flownAs } from './things.js';

/** From the edge of any pad: a rotor comes down there. */
const FROM_PAD_M = 45;
const AWAY_M = [70, 80, 90, 100, 115, 130, 150, 170, 200, 240];
/** Two helicopters in the grass, from one middle to the other. */
const APART_M = 34;
/** Somebody has made a base of it already, when so many things stand that close. */
const FURNISHED = { within: 300, things: 4 };

/** @param {import('./index.js').Asked} asked @param {import('./index.js').LifeWorld} world @returns {import('./index.js').Life} */
export function padsLife(asked, world, random) {
  const operations = [], told = [], count = { statics: 0, flights: 0, bases: 0, ships: 0 }, all = groups(world.state);
  for (const base of world.bases.filter(({ kind }) => kind === 'pad')) {
    const room = roomAround(world, base), before = operations.length, left = () => world.room.statics - operations.length;
    const isOff = (p, radiusM = 0) => base.pads.every((pad) => distance(pad, p) >= FROM_PAD_M + halfOf(world.tables, pad) + radiusM);
    const around = { ...room, isOpen: (p, radiusM) => isOff(p, radiusM) && room.isOpen(p, radiusM) };
    const parked = helicoptersBeside(world, random, { base, room: around, left: left() });
    operations.push(...parked);
    if (isFurnished(all, base, FURNISHED.within, (one) => isPad(one) || isLife(one)) < FURNISHED.things) {
      for (const layout of world.tables.life.posts) {
        const pieces = piecesOf(world, random, layout, base.country);
        if (pieces.length > left()) break;
        const laid = layAround(random, around, base, pieces, { awayM: AWAY_M, headingDeg: base.group.headingDeg });
        if (!laid) continue;
        laid.forEach((one) => room.take(one, one.radiusM));
        operations.push(...operationsOf(world, base, 'pads', laid, operations.length));
      }
      operations.push(...campsBeside(world, random, { base, room: around, eye: base, count: world.level.camps - 1, left: left(),
        kind: 'pads', from: operations.length }));
    }
    if (operations.length > before) count.bases++;
    const wanted = world.level.helicopters;
    if (!parked.length) told.push({ code: 'NO_ROOM_BY_PAD', params: { base: base.name } });
    else if (parked.length < wanted) told.push({ code: 'FEWER_AIRCRAFT', params: { base: base.name, placed: parked.length, wanted } });
  }
  return { operations, told, count: { ...count, statics: operations.length } };
}

const halfOf = ({ statics }, { type }) => Math.max(...(statics.types[type]?.sizeM ?? [20])) / 2;

/** Two by two, those that the players fly and others of the country. */
function helicoptersBeside(world, random, { base, room, left }) {
  const { tables, year, level } = world, isOne = ({ category }) => category === 'helicopter', operations = [];
  const own = base.flights.map((flight) => flownAs(tables, flight)).filter(Boolean).filter(isOne).slice(0, 1);
  const others = aircraftOf(tables, base.country, year).filter((one) => isOne(one) && one.type !== own[0]?.type);
  const cast = [...own, ...(others.length ? [pick(random, others)] : [])];
  const wanted = Math.min(level.helicopters, left);
  for (let n = 0; cast.length && operations.length < wanted; n++) {
    const aircraft = cast[n % cast.length], radiusM = Math.max(...aircraft.sizeM.slice(0, 2)) / 2;
    const pair = Array.from({ length: Math.min(2, wanted - operations.length) }, (_, i) => (
      { x: i * -4, y: i * APART_M, headingDeg: 0, radiusM }));
    const laid = layAround(random, room, base, pair, { awayM: AWAY_M, headingDeg: base.group.headingDeg + Math.round(random() * 4) * 10 });
    if (!laid) break;
    for (const one of laid) {
      room.take(one, radiusM);
      operations.push(world.put(base, 'pads', { type: aircraft.type, country: aircraft.country ?? base.country,
        pos: { x: one.x, y: one.y }, headingDeg: one.headingDeg, ...(aircraft.livery && { livery: aircraft.livery }) }));
    }
  }
  return operations;
}
