import calendar from './gp/calendar.json' with { type: 'json' };

// These IDs are permanent. Changing the calendar order must not reassign any saved runs.
const ids = {
  monza: 201,
  spa: 202,
  silverstone: 203,
  spielberg: 204,
  suzuka: 205,
  interlagos: 206,
  austin: 207,
  melbourne: 208,
  shanghai: 209,
  miami: 210,
  montreal: 211,
  monaco: 212,
  barcelona: 213,
  hungaroring: 214,
  zandvoort: 215,
  madrid: 216,
  baku: 217,
  sepang: 218,
  singapore: 219,
  mexico: 220,
  vegas: 221,
  lusail: 222,
  yasmarina: 223,
};
export const battleCircuits = calendar
  .filter((c) => Object.hasOwn(ids, c.key))
  .map(({ key, name, country }) => ({ key, name, country, version: ids[key] }));
export const byCircuit = (key) => battleCircuits.find((c) => c.key === key);
export const byVersion = (version) => battleCircuits.find((c) => c.version === version);
export function battleUrl(key, query = '') {
  const values = [
    key === 'snow' && 'mode=snow',
    'battle=1',
    byCircuit(key) && 'circuit=' + key,
    query.slice(1),
  ];
  return '?' + values.filter(Boolean).join('&');
}
