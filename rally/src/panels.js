import { clamp, sm } from './course.js';

// Вмятины остаются в системе кузова после разворота или второго удара.
// В каждой записи только числа, чтобы интерполяция и призрак работали одинаково.
export const panels = ['frontL', 'frontR', 'sideL', 'sideR', 'backL', 'backR'];
export const separated = (l, r) => Math.max(l, r) > 0.78 || l + r > 1.18;
export function clearPanels(c) {
  for (const name of panels) c[name] = 0;
}
export function fracture(c, energy, kind, side, local) {
  const nose = local?.y ?? -1.82;
  const x = clamp(local?.x ?? side * 0.72, -1, 1);
  const z = clamp(nose, -2.14, 2.14);
  const longitudinal = sm(Math.abs(z), 0.68, 1.9);
  const edge = sm(Math.abs(x), 0.22, 0.81);
  const left = 1 - sm(x, -0.1, 0.69) * 0.94;
  const right = 1 - sm(-x, -0.1, 0.69) * 0.94;
  const magnitude = clamp(
    energy * (kind === 'Wall' ? 1.87 : kind === 'Car' ? 2.22 : kind === 'Cone' ? 0.49 : 1.75),
  );
  const end = longitudinal * magnitude;
  const lateral = magnitude * (1 - longitudinal * 0.72) * edge;
  const front = z < 0 ? 'front' : 'back';
  const increase = (key, v) => {
    c[key] = clamp(c[key] + v * (1 - 0.28 * c[key]));
  };
  const wing = c.backL + c.backR;
  const intact = !separated(c[front + 'L'], c[front + 'R']);
  const worst = Math.max(...panels.map((name) => c[name]));
  increase(front + 'L', left * end);
  increase(front + 'R', right * end);
  increase('sideL', lateral * left);
  increase('sideR', lateral * right);
  const detached = wing < 0.94 && c.backL + c.backR >= 0.94;
  const bumper = intact && separated(c[front + 'L'], c[front + 'R']) ? (z < 0 ? 'nose' : 'tail') : null;
  const glass = worst < 0.56 && Math.max(...panels.map((name) => c[name])) >= 0.56;
  // Координаты точки удара храним в момент контакта, до следующего шага.
  const cos = Math.cos(c.h),
    sin = Math.sin(c.h);
  return {
    x: c.x + x * cos - z * sin,
    y: c.y,
    z: c.z + x * sin + z * cos,
    h: c.h,
    localX: x,
    localZ: z,
    detached,
    glass,
    bumper,
    vx: c.vx,
    vz: c.vz,
    p: c.p,
    q: c.q,
    originX: c.x,
    originZ: c.z,
  };
}
