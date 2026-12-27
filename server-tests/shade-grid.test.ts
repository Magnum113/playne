import { describe, expect, it } from "vitest";
import { makeShadeGrid, shadeGridCells, checkShadeGrid } from "../server/shade-grid";
import { publicChallenge, safeReturn } from "../server/scoring";
import { validShadeMode, GRID_TIME_MS } from "../src/colorfle";

function lightness(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const x = parseInt(hex.slice(i, i + 2), 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return (
    0.2104542553 * Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) +
    0.793617785 * Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) -
    0.0040720468 * Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  );
}

describe("Odd shade boards", () => {
  it("decreases visible lightness separation after 8-bit RGB rounding, for both signs and across the hue range", () => {
    let seed = 43;
    for (let i = 0; i < 360; i++) {
      const boards = makeShadeGrid(() => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32);
      expect(boards).toHaveLength(5);
      let previous = 1;
      boards.forEach((board, index) => {
        const cells = shadeGridCells(board, index);
        expect(cells).toHaveLength((index + 2) ** 2);
        expect(cells.filter((c) => c !== board.base)).toEqual([board.different]);
        const difference = Math.abs(lightness(board.base) - lightness(board.different));
        expect(difference).toBeLessThan(previous);
        expect(difference).toBeGreaterThan(0.014);
        previous = difference;
      });
    }
  });
  it("rejects malformed or premature answers and ignores client time and score", () => {
    const board = makeShadeGrid(() => 0)[0];
    const verify = (data: any, ms = 100) => checkShadeGrid(board, 0, GRID_TIME_MS, data, ms);
    for (const cell of [-1, 4, 1.8, "0", true, null, undefined]) expect(() => verify({ cell })).toThrow();
    expect(() => verify({ expired: true })).toThrow();
    expect(() => checkShadeGrid(board, 0, undefined, { cell: 0 }, 0)).toThrow();
    expect(verify({ cell: 0 }, 1000).score).toBe(100);
    expect(verify({ cell: 0, elapsedMs: 1, score: 100 }, 5500).score).toBe(85);
    expect(verify({ cell: 0 }, GRID_TIME_MS - 1).score).toBe(70);
    expect(verify({ cell: 1 }).score).toBe(0);
    expect(verify({ cell: 0 }, GRID_TIME_MS)).toMatchObject({ timedOut: true, score: 0, cell: null });
    expect(verify({ expired: true }, GRID_TIME_MS + 100)).toMatchObject({
      elapsedMs: GRID_TIME_MS,
      score: 0,
    });
  });
  it("never exposes future boards or answers, restricts this mode to the shade game", () => {
    expect(publicChallenge("colorfle", { boards: makeShadeGrid(), mode: "grid", timers: {} })).toEqual({
      mode: "grid",
      count: 5,
    });
    expect(validShadeMode("grid")).toBe(true);
    expect(safeReturn("/colorfle/?mode=grid")).toBe("/colorfle/?mode=grid");
    expect(safeReturn("/geo/?mode=grid")).toBe("/account/");
  });
});
