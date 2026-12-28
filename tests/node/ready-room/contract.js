/** The example of the contract between a Ready Room and the pages it opens, field by field. */
export const SESSION = { event_id: '7c1f0c52-6a0e-4b7e-9f0e-2f1f5f0a9d11', occ_date: '2027-01-06' };
export const EXAMPLE = {
  format: 'dcs-mission-context-v1',
  ...SESSION,
  titre: 'Fulda, deuxième soir',
  type: 'mission',
  debut: '2027-01-06T20:00:00+00:00',
  duree_min: 120,
  theatre: 'GermanyCW',
  map_name: 'Germany (Cold War)',
  inscrits: [
    { nom: 'Pilote 1', etat: 'present', moi: true, escadrille: { designation: 'ALPHA-1', callsign: 'Exemple' }, types: ['Mi-24P'] },
    { nom: 'Pilote 2', etat: 'maybe', moi: false, escadrille: null, types: [] },
  ],
  mon_travail: { id: 'd1', nom: 'Fulda', le: '2027-01-02T18:12:00+00:00' },
  peut_deposer: true,
};
export const EVENT = { ...SESSION, titre: EXAMPLE.titre, debut: EXAMPLE.debut };

/** A pilot who is coming, unless `more` says otherwise. */
export const pilot = (name, types, more = {}) => ({ name, isComing: true, isMe: false, squadron: null, types, ...more });
