import { clamp, ease, lane } from './spec.js';

export const PIT_LIMIT = 80 / 3.6;
export const BOX = -36;
export const WHEEL_OFF = 0.235;
export const WHEEL_ON = 0.642;
export const PIT_LIFT = 0.088;
export const NOSE_OFF = 0.17;
export const NOSE_ON = 0.8;

// A call made after passing the entry books the following lap, provided
// there is still a racing lap left. The grid has negative coordinates.
export function pitDistance(r) {
  if (!r.formula || r.me.pitting || r.me.finish || r.me.dnf) return Infinity;
  const { length, pitIn } = r.track;
  const line = Math.max(1, 1 + Math.floor((r.me.s + pitIn) / length));
  return line < r.config.laps ? line * length - pitIn - r.me.s : Infinity;
}
export function mustChange(r, distance = pitDistance(r)) {
  return (
    Number.isFinite(distance) &&
    !r.hasStrategy() &&
    r.me.s + distance + r.track.pitIn > r.total - 1.5 * r.track.length
  );
}
// A fresh booking briefly confirms the side and distance even on the opposite
// side of the circuit. Zero progress is visible, null means hide the card.
export function pitGuide(r, distance, needed, showUntil) {
  if (!Number.isFinite(distance)) return null;
  const range = r.me.request || needed ? 640 : 350;
  if (distance >= range && (!r.me.request || r.time >= showUntil)) return null;
  return clamp(1 - distance / range);
}
export function pitPath(t, s, pit) {
  const pos = lane(t, s);
  const entry = ease(s, pit.start, pit.line - 150);
  const pass = ease(Math.abs(s - pit.box), 3, 18) * ease(Math.abs(pos), 0, 10);
  return pos - t.pitSide * 3.24 * pass + (1 - entry) * pit.from;
}

// Timings are in simulation seconds, so stopping, pausing and replaying
// use identical hand-offs. A penalty is served before anyone touches the car.
export function pitMotion(pit) {
  const servicing = pit.phase === 'stop';
  const elapsed = servicing ? Math.max(0, pit.time - pit.pen) : 0;
  const wheels = servicing ? clamp(elapsed / pit.wheelTime) : +(pit.phase === 'out');
  const remaining = servicing ? pit.duration - elapsed : 0;
  const lift = servicing ? PIT_LIFT * ease(wheels, 0.054, 0.198) * ease(remaining, 0.22, 0.51) : 0;
  const repair = servicing && pit.repair ? clamp(elapsed / pit.duration) : 0;
  return { wheels, lift, remaining, repair, elapsed };
}
export function serviceStage(pit, wheels) {
  if (pit.time < pit.pen) return 'Штраф';
  if (wheels < 0.18) return 'Подъём';
  if (wheels < 0.45) return 'Снятие колёс';
  if (wheels < WHEEL_ON) return 'Установка';
  if (wheels < 0.82) return 'Затяжка гаек';
  if (pit.repair && pit.time - pit.pen < pit.duration - 0.45) return 'Замена крыла';
  return 'Спуск';
}
