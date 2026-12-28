// Смена разрешения пересоздаёт все промежуточные буферы. Одиночный
// долгий кадр или быстрый монитор не должны запускать это посреди поворота.
export function resolution(coarse) {
  const max = coarse ? 750000 : 1550000;
  let budget = max,
    elapsed = 0,
    count = 0,
    slow = 0,
    stable = 0,
    smoothTime = 0,
    previousOverload = false;
  function reset() {
    elapsed = count = slow = stable = smoothTime = 0;
    previousOverload = false;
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
      if (dt > 1 / 48) {
        slow++;
        smoothTime = 0;
      } else smoothTime += dt;
      if (elapsed < 0.9) return;
      const fps = count / elapsed;
      // Короткая серия задержек при ударе может исказить среднее.
      // Ждём подтверждения, если частота успела восстановиться.
      // Редкие, но повторяющиеся пропуски учитываем со второго окна.
      const overloaded = fps < 50 && slow >= 4;
      const reduce = overloaded && (previousOverload || (smoothTime < 0.35 && slow * 5 >= count));
      previousOverload = overloaded;
      if (reduce) {
        const current = Math.min(native, budget);
        if (current > 410000) budget = Math.max(410000, current * (fps < 35 ? 0.68 : 0.82));
        stable = 0;
      } else if (fps > 57 && slow < 3 && budget < max) {
        stable += elapsed;
        if (stable >= 6) {
          const next = budget * 1.18;
          // Не пересоздаём все буферы ещё раз ради последних 2% по ширине.
          budget = next >= 0.96 * max ? max : next;
          stable = 0;
        }
      } else stable = 0;
      elapsed = count = slow = 0;
    },
  };
}
