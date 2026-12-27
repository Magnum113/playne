// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { newShadeSession, readSavedShadeSession, SHADE_KEY } from "../src/colorfle";
import { shadeCards } from "../src/ShadeCards";

afterEach(() => localStorage.removeItem(SHADE_KEY));

describe("home shade cards", () => {
  it("renders a decorative grid without creating a game or a second tap target", () => {
    const [palette, grid] = shadeCards(readSavedShadeSession());
    expect(palette.path).toBe("/colorfle/?mode=classic");
    expect(grid.path).toBe("/colorfle/?mode=grid");
    const art = document.createElement("div");
    art.innerHTML = renderToStaticMarkup(<grid.Preview />);
    expect(art.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(art.querySelectorAll("rect")).toHaveLength(9);
    expect(art.querySelectorAll(".preview-grid-target")).toHaveLength(1);
    expect(art.querySelector("a, button, [tabindex]")).toBeNull();
    expect(localStorage.getItem(SHADE_KEY)).toBeNull();
  });

  it("keeps the palette and the grid distinct after switching modes", () => {
    const saved = newShadeSession(undefined, Math.random, "grid");
    saved.stats = { played: 1, best: 371 };
    localStorage.setItem(SHADE_KEY, JSON.stringify(saved));
    const [palette, grid] = shadeCards(readSavedShadeSession());
    expect(palette.path).toBe("/colorfle/?mode=classic");
    expect(grid.detail).toBe("Твой рекорд: 371 / 500");
    const timed = newShadeSession(saved, Math.random, "timed");
    timed.stats = { played: 2, best: 486 };
    const [timedCard, gridCard] = shadeCards(timed);
    expect(timedCard.path).toBe("/colorfle/?mode=timed");
    expect(gridCard.detail).toBe(grid.detail);
    expect(gridCard.path).toBe(grid.path);
  });

  it("never substitutes a palette score for a missing grid record", () => {
    const saved = newShadeSession();
    saved.stats = { played: 4, best: 482 };
    expect(shadeCards(saved)[1].detail).toBe("5 раундов · 500 очков");
    localStorage.setItem(SHADE_KEY, "{");
    expect(readSavedShadeSession()).toBeNull();
  });
});
