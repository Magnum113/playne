import { GRID_TIME_MS, hsvToHex, shadeDistance, type HSV } from "../src/colorfle";

// Distance is measured on the RGB values the screen will actually receive.
// Keeping the hue stable within a board makes it a lightness puzzle.
const contrasts = [0.17, 0.11, 0.071, 0.045, 0.023] as const;
type Board = { base: string; different: string; position: number };

export function makeShadeGrid(random = Math.random): Board[] {
  const offset = Math.floor(random() * 360);
  return contrasts.map((distance, index) => {
    const base: HSV = {
      h: (offset + index * 137 + Math.floor(random() * 32)) % 360,
      s: 38 + Math.floor(random() * 32),
      v: 64 + Math.floor(random() * 13),
    };
    // Some saturated blues cannot get light enough before v reaches 100.
    // Search both directions when necessary, avoiding clipping and duplicate cells.
    const sign = random() < 0.5 ? -1 : 1;
    let best = base,
      error = Infinity;
    for (const direction of [sign, -sign]) {
      for (let v = base.v + direction; v > 0 && v <= 100; v += direction) {
        const candidate = { ...base, v };
        const delta = shadeDistance(base, candidate);
        if (Math.abs(delta - distance) < error) {
          error = Math.abs(delta - distance);
          best = candidate;
        }
        if (delta >= distance) break;
      }
      if (error <= 0.006) break;
    }
    return {
      base: hsvToHex(base),
      different: hsvToHex(best),
      position: Math.floor(random() * (index + 2) ** 2),
    };
  });
}

export function shadeGridCells(board: Board, index: number) {
  return Array.from({ length: (index + 2) ** 2 }, (_, i) =>
    i === board.position ? board.different : board.base,
  );
}

export function checkShadeGrid(
  board: Board,
  index: number,
  deadline: number | undefined,
  input: { cell?: number; expired?: boolean } | null,
  now: number,
) {
  if (!board || !deadline || !Number.isFinite(deadline)) throw Error("Сначала начни раунд");
  const timedOut = now >= deadline;
  if (input?.expired && !timedOut) throw Error("Время ещё не истекло");
  const cell = input?.cell;
  if (
    !timedOut &&
    (typeof cell !== "number" || !Number.isInteger(cell) || cell < 0 || cell >= (index + 2) ** 2)
  )
    throw Error("Выбери клетку на поле");
  const elapsedMs = Math.max(0, Math.min(GRID_TIME_MS, GRID_TIME_MS + now - deadline));
  // Full marks within one second. A correct answer always earns at least 70.
  const bonus = Math.min(30, Math.round((30 * (GRID_TIME_MS - elapsedMs)) / (GRID_TIME_MS - 1000)));
  return {
    cell: timedOut ? null : cell,
    correct: board.position,
    color: board.different,
    timedOut,
    elapsedMs,
    score: !timedOut && cell === board.position ? 70 + bonus : 0,
  };
}
