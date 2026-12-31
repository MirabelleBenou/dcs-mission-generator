/**
 * The fighters that a draw puts on air patrol, by family of forces and period; newest first, the first already in service flies. An escort
 * that is added by hand is taken among them too.
 */
export const PATROL_TYPES = {
  east: { coldWar: ['MiG-21Bis', 'MiG-19P', 'MiG-15bis'], modern: ['MiG-29A', 'MiG-21Bis'] },
  nato: { coldWar: ['F-5E-3', 'F-100D', 'F-86F Sabre'], modern: ['F-16C_50', 'F-5E-3'] },
};
