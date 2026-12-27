import { describe, expect, it } from "vitest";
import { evaluateMalokto, MALOKTO_BANK_START, MALOKTO_PACKS, maloktoPack, normalizeRareAnswer } from "../server/malokto-bank";
import { maloktoDifficulty } from "../server/malokto-difficulty";

describe("Мало кто — ежедневный банк", () => {
  it("contains five unique prompts per day with unambiguous aliases", () => {
    expect(MALOKTO_PACKS.length).toBeGreaterThanOrEqual(63);
    const prompts = new Set<string>();
    for (const pack of MALOKTO_PACKS) {
      expect(pack).toHaveLength(5);
      expect(new Set(pack.map(task => task.category)).size).toBe(5);
      for (const task of pack) {
        expect(prompts.has(task.prompt), task.prompt).toBe(false);
        prompts.add(task.prompt);
        expect(task.answers.length, task.prompt).toBeGreaterThanOrEqual(2);
        const map = new Map<string, string>();
        for (const answer of task.answers) {
          expect([25, 45, 70, 100]).toContain(answer.score);
          for (const alias of [answer.name, ...answer.aliases]) {
            const key = normalizeRareAnswer(alias);
            expect(key, task.prompt).not.toBe("");
            expect(map.get(key) ?? answer.name, `${task.prompt}: ${alias}`).toBe(answer.name);
            map.set(key, answer.name);
            expect(evaluateMalokto(task, 1000, alias, 2000)).toMatchObject({ name: answer.name, score: answer.score });
          }
        }
        expect(Math.max(...task.answers.map(answer => answer.score)), task.prompt).toBe(100);
      }
    }
    expect(prompts.size).toBe(MALOKTO_PACKS.length * 5);
    expect(maloktoPack(MALOKTO_BANK_START, MALOKTO_BANK_START)).toEqual(MALOKTO_PACKS[0]);
    expect(maloktoPack("2026-11-22", MALOKTO_BANK_START)).toBeUndefined();
    expect(maloktoPack("2026-12-23", MALOKTO_BANK_START)?.[0].id).toBe("mk-31-1");
    expect(maloktoPack("2027-01-24", MALOKTO_BANK_START)?.map(q => q.id)).toContain("mk-63-3");
  });

  it("preserves the current date and eases players in across future calendar cycles", () => {
    expect(maloktoPack("2026-12-27", MALOKTO_BANK_START)?.[0].id).toBe("mk-35-5");
    const first = new Set<string>();
    for (let i = 0; i < 3650; i++) {
      const date = new Date(Date.parse("2026-12-28") + i * 86400000).toISOString().slice(0, 10);
      const pack = maloktoPack(date, MALOKTO_BANK_START)!;
      const levels = pack.map(q => maloktoDifficulty(q.id));
      expect(levels[0], date).toBeLessThanOrEqual(2);
      expect(levels).toEqual([...levels].sort((a, b) => a - b));
      first.add(pack[0].category);
    }
    expect(first.size).toBe(5);
  });

  it("scores inflections, symbols and name variants only in the right question", () => {
    for (const [row, column, input, name] of [
      [1, 1, "Бразилию", "Бразилия"], [7, 1, "РФ", "Россия"],
      [5, 3, "С", "Углерод"], [8, 3, "кг", "Килограмм"],
      [35, 4, "Лису", "Лиса"], [40, 4, "«Щелкунчик»", "Щелкунчик"],
      [22, 4, "Нафнаф", "Наф-Наф"], [59, 4, "100м", "100"],
    ] as const) {
      const task = MALOKTO_PACKS[row - 1][column - 1];
      expect(evaluateMalokto(task, 0, input, 2000)).toEqual(evaluateMalokto(task, 0, name, 2000));
    }
    for (const wrong of ["РФ", "Бразил", "Бразилия или Перу", "Перу!"]) {
      expect(() => evaluateMalokto(MALOKTO_PACKS[0][0], 0, wrong, 1000)).toThrow("Попробуй другой");
    }
    expect(() => evaluateMalokto(MALOKTO_PACKS[34][1], 0, "С", 1000)).toThrow("Попробуй другой");
  });

  it("keeps daily play open after the last pack without repeating a recent question", () => {
    const lastSeen = new Map<string, number>();
    const days = MALOKTO_PACKS.length;
    for (let i = 0; i < days * 4; i++) {
      const date = new Date(Date.parse(MALOKTO_BANK_START) + i * 86400000).toISOString().slice(0, 10);
      const pack = maloktoPack(date, MALOKTO_BANK_START)!;
      expect(pack).toHaveLength(5);
      expect(new Set(pack.map(task => task.category)).size).toBe(5);
      expect(maloktoPack(date, MALOKTO_BANK_START)).toEqual(pack);
      for (const task of pack) {
        const previous = lastSeen.get(task.id);
        if (previous !== undefined) expect(i - previous).toBeGreaterThanOrEqual(days - 4);
        lastSeen.set(task.id, i);
      }
    }
  });

  it("accepts Cyrillic case, ё and dash variants without merging distinct letters", () => {
    const names = MALOKTO_PACKS[0][1];
    expect(evaluateMalokto(names, 0, "  ё ", 1000).name).toBe("Ё");
    expect(evaluateMalokto(names, 0, "е", 1000).name).toBe("Е");
    const geo = MALOKTO_PACKS.flat().find(task => task.answers.some(answer => answer.name === "Коста-Рика"))!;
    expect(evaluateMalokto(geo, 0, " КОСТА — РИКА ", 1000).name).toBe("Коста-Рика");
  });

  it("rejects unknown and empty answers before the deadline and returns zero after it", () => {
    const task = MALOKTO_PACKS[0][0];
    expect(() => evaluateMalokto(task, 0, "Москва", 29999)).toThrow("Попробуй другой");
    expect(() => evaluateMalokto(task, 0, null, 29999)).toThrow("Введи один ответ");
    expect(evaluateMalokto(task, 0, "Бразилия", 30000)).toEqual({ name: null, score: 0, elapsedMs: 30000 });
  });
});
