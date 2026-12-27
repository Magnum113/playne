import { byCircuit, battleUrl } from './battle-routes.js';

const route = new URL(location.href).searchParams;
export const city = route.get('mode') !== 'snow';
export const battle = route.get('battle') === '1';
export const circuit = battle && city ? byCircuit(route.get('circuit')) : undefined;
export const trackKey = city ? (circuit?.key ?? 'port') : 'snow';
export function modePath(query = '', asphalt = city, armed = battle) {
  if (armed) return battleUrl(asphalt ? (circuit?.key ?? 'port') : 'snow', query);
  const values = [!asphalt && 'mode=snow', query.slice(1)].filter(Boolean);
  return values.length ? '?' + values.join('&') : '';
}
export const courseName = circuit?.name ?? (city ? 'Порт Аврора' : 'Северный перевал');
export const preference = city ? 'playne.garage.city' : 'playne.garage.snow';
