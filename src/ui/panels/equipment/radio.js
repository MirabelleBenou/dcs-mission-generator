/** The frequency of a flight, and the channels that its players find in their radios. */
import { t } from '../../i18n.js';
import { el } from '../../dom.js';
import { modulationsAt } from '../../../core/equipment.js';
import { button, note, numberField, refusable, section } from '../../kit.js';
import { number } from '../../words.js';
import { tryTo } from '../run.js';
import { radiosIn } from './carried.js';
import { aircraftOf, scopeRow } from './scope.js';

/** @param {import('../../app.js').App} app @param {import('../../../core/views.js').GroupView} group */
export function radioSection(app, group) {
  const { frequencyMhz, players } = group;
  return section({ id: 'group.radio', title: t('radio.title'), open: false,
    summary: [frequencyMhz !== null && `${number(frequencyMhz)} MHz`, players > 0 && t('radio.players', { n: players })].filter(Boolean)
      .join(', '),
    body: () => radioBody(app, group) });
}

function radioBody(app, group) {
  const players = aircraftOf(app, group).filter(({ player }) => player), [first] = players;
  const radios = first ? radiosIn(app, group, first) : [];
  return [
    numberField({ label: t('radio.flight'), name: 'radio.flight', value: group.frequencyMhz ?? '', min: .1, max: 1000, bare: true,
      unit: 'MHz', onChange: mhz => tryTo(app, 'set_group', { groupId: group.id, frequencyMhz: mhz }, 'op.frequency') }),
    scopeRow(app, group, 'radio'),
    ...radios.map(radio => channelsOf(app, players.map(({ id }) => id), radio)),
    note(t(!first ? 'radio.noPlayer' : radios.length ? 'radio.text' : 'radio.none'))];
}

/** One radio: what it holds in a line, its channels when it is opened. */
function channelsOf(app, unitIds, set) {
  const { radio, name, bandsMhz, first, channels } = set;
  return section({ id: `group.radio.${radio}`, title: name ?? t('radio.number', { radio }), open: false,
    summary: `${channels.slice(0, 3).map(({ mhz }) => number(mhz)).join(', ')}${channels.length > 3 ? '…' : ''}`,
    body: () => [
      bandsMhz.length > 0 && note(t('radio.bands', { bands: bandsMhz.map(([low, high]) => `${number(low)}–${number(high)}`).join(', ') })),
      el('div', { class: 'mg-channels' }, el('div', { class: 'mg-channel mg-channel-head', 'aria-hidden': 'true' }, el('span', {}),
        el('span', {}, 'MHz'), el('span', {}), el('span', {}, t('radio.channelName'))),
      ...channels.map(one => channelRow(app, unitIds, { set, one, shown: one.channel - 1 + first })))] });
}

/** AM or FM: a button where DCS lets the player choose, else the word alone, that of the file or that of the band. */
function heardIn(set, { mhz, modulation }, id, onChoice) {
  const [usual, other] = modulationsAt(set, mhz), now = modulation ?? usual;
  return other ? button({ label: now, name: `${id}.modulation`, onClick: () => onChoice(now === 'AM' ? 'FM' : 'AM') })
    : el('span', { class: 'mg-heard' }, now ?? '–');
}

function channelRow(app, unitIds, { set: { radio, ...bands }, one, shown }) {
  const { channel, mhz, name = '' } = one, id = `radio.${radio}.${channel}`;
  const set = changes => tryTo(app, 'set_radio', { unitIds, radio, channels: [{ channel, mhz, ...changes }] }, 'op.radio');
  const cell = (key, value, label, attributes, change) => {
    const control = el('input', { type: 'text', name: `${id}.${key}`, autocomplete: 'off', 'aria-label': label, ...attributes });
    control.value = value;
    const reason = refusable(control);
    control.addEventListener('change', () => control.refuse(change(control.value.trim())));
    return { control, reason };
  };
  const tuned = cell('mhz', number(mhz), t('radio.mhzOf', { channel: shown }), { inputmode: 'decimal' }, typed => {
    const next = Number(typed.replace(/\s/g, '').replace(',', '.'));
    return next > 0 && Number.isFinite(next) ? set({ mhz: next }) : t('kit.atLeast', { min: number(.1) });
  });
  const named = cell('name', name, t('radio.nameOf', { channel: shown }), {}, typed => set({ name: typed }));
  return el('div', { class: 'mg-field' }, el('div', { class: 'mg-channel' }, el('span', { class: 'mg-data' }, String(shown)), tuned.control,
    heardIn(bands, one, id, modulation => tuned.control.refuse(set({ modulation }))), named.control), tuned.reason, named.reason);
}
