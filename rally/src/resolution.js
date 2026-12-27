// Смена разрешения пересоздаёт все промежуточные буферы. Одиночный
// долгий кадр или быстрый монитор не должны запускать это посреди поворота.
export function resolution(coarse) {
  const max = coarse ? 750000 : 1550000;
  let budget = max,
    elapsed = 0,
    count = 0,
    slow = 0,
    stable = 0;
  function reset() {
    elapsed = count = slow = stable = 0;
  }
  return {
    get pixels() {
      return budget;
    },
    reset,
    sample(dt, native) {
      if (!(dt > 0)) return;
      elapsed += dt;
      count++;
      if (dt > 1 / 48) slow++;
      if (elapsed < 0.9) return;
      const fps = count / elapsed;
      if (fps < 50 && slow >= 4) {
        const current = Math.min(native, budget);
        if (current > 410000) budget = Math.max(410000, current * (fps < 35 ? 0.68 : 0.82));
        stable = 0;
      } else if (fps > 57 && slow < 3 && budget < max) {
        stable += elapsed;
        if (stable >= 6) {
          budget = Math.min(max, budget * 1.18);
          stable = 0;
        }
      } else stable = 0;
      elapsed = count = slow = 0;
    },
  };
}
