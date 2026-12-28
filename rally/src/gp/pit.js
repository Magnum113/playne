import { clamp, ease, lane, mix } from './spec.js';
import { pitDivider, PIT_WALL_START, PIT_ENTRY_MARGIN } from './tracks.js';

export const PIT_LIMIT = 80 / 3.6;
export const BOX = -36;
export const WHEEL_OFF = 0.235;
export const WHEEL_ON = 0.642;
export const PIT_LIFT = 0.088;
export const NOSE_OFF = 0.17;
export const NOSE_ON = 0.8;

// Leave room to merge from the opposite side on an automatic call. A car
// already steering across the dotted line can join right up to the divider.
export const PIT_CALL_END = PIT_WALL_START - 26;
export const PIT_ENTRY_END = PIT_WALL_START - 6;
export const openPitLap = (r) => r.formula && r.me.lap < r.config.laps;

export function pitEntry(track, c, before, line) {
  const offset = c.s - line;
  if (offset >= PIT_ENTRY_END || offset < -track.pitIn - PIT_ENTRY_MARGIN) return false;
  if (c.request && c.s >= before && offset >= -track.pitIn && before < line + PIT_CALL_END) return true;
  if (c.id || c.s <= before || c.v <= 0) return false;
  const side = track.pitSide;
  const centre = c.d * side;
  const divider = pitDivider(track);
  if (centre >= divider) return true;
  // With deliberate outward steering use the leading wheel rather than
  // waiting for the whole chassis. Just clipping the kerb is not a request.
  if (centre < track.width / 2 || c.steer * side < 0.12 || c.yaw * side < 0.02) return false;
  const wheel = Math.fround(0.804 * Math.cos(c.yaw) + 1.7 * side * Math.sin(c.yaw));
  return centre + wheel >= divider;
}

// The booking remains valid throughout the approach, including past the
// sign. Grid coordinates are negative, so the first entry belongs to lap 1.
export function pitDistance(r) {
  if (!openPitLap(r) || r.me.pitting || r.me.finish || r.me.dnf) return Infinity;
  const { length, pitIn } = r.track;
  const line = Math.max(r.me.lap, 1 + Math.floor((r.me.s - PIT_CALL_END) / length));
  return line < r.config.laps ? Math.max(0, line * length - pitIn - r.me.s) : Infinity;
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
  const bypass = t.pitSide * 3.24 * ease(Math.abs(s - pit.box), 3, 18);
  const split = pit.line + PIT_WALL_START;
  if (s < split) {
    // Capture the real lateral position when entering midway along the
    // opening. Adding it to an already displaced lane would jump sideways.
    const merge = ease(s, pit.start, split - Math.min(5, (split - pit.start) / 3));
    return mix(pit.from, lane(t, split) - bypass, merge);
  }
  const pos = lane(t, s);
  return pos - bypass * ease(Math.abs(pos), 0, 10);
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
