export const city = new URL(location.href).searchParams.get('mode') !== 'snow';
export function modePath(query = '') {
  if (city) return query;
  return '?mode=snow' + (query ? '&' + query.slice(1) : '');
}
export const courseName = city ? 'Порт Аврора' : 'Северный перевал';
export const preference = city ? 'playne.garage.city' : 'playne.garage.snow';
