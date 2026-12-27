export const city = new URL(location.href).searchParams.get('mode') !== 'snow';
export const battle = new URL(location.href).searchParams.get('battle') === '1';
export function modePath(query = '', asphalt = city, armed = battle) {
  const values = [!asphalt && 'mode=snow', armed && 'battle=1', query.slice(1)].filter(Boolean);
  return values.length ? '?' + values.join('&') : '';
}
export const courseName = city ? 'Порт Аврора' : 'Северный перевал';
export const preference = city ? 'playne.garage.city' : 'playne.garage.snow';
