import { describe, it, expect, vi } from "vitest";
import { vehicles } from "../rally/src/vehicles.js";
import {
  type RaceCard,
  renderRacePng,
  raceLink,
  racePage,
  racePagePolicy,
} from "../server/race-preview";
// @ts-expect-error Standalone Node ESM entrypoint
import { handle } from "../ops/share-gateway/api/index.mjs";

const source = "https://playne.ru";
const card: RaceCard = {
  code: "vx2-QS7_L0np",
  ms: 92732,
  vehicle: 1,
  city: true,
  nickname: "Гость",
};
const url = "https://go.playne.ru/r/" + card.code;
const path = "/r/" + card.code;
const originPath = source + "/api/race/links/" + card.code;
const token = "af829551-7cd6-4651-818f-a71d8aa7037c";
const mock = () => ({ statusCode: 0, setHeader: vi.fn(), end: vi.fn() });

describe("Гоночные карточки Playne", () => {
  it("выдаёт короткую ссылку и отдельный адрес картинки для игры", () => {
    expect(raceLink(source, card.code)).toEqual({
      url,
      imageUrl: expect.stringMatching(
        new RegExp("^" + originPath + "/image\\.png\\?v="),
      ),
    });
    expect(raceLink("http://localhost:3333", card.code).url).toBe(
      "http://localhost:3333/api/race/links/" + card.code,
    );
  });
  it("показывает в исходном HTML правильную трассу и время, экранирует ник", () => {
    const page = racePage(source, token, {
      ...card,
      nickname: 'Иван & <script>"</script>',
      city: false,
      vehicle: 5,
      ms: 55562,
    });
    expect(page).toContain(
      'property="og:title" content="Иван &amp; &lt;script&gt;&quot;&lt;/script&gt; · 00:55.562',
    );
    expect(page).toContain("Северный перевал · Porsche 911 Carrera 4S");
    expect(page).toContain(
      `id="play" href="${source}/race/?mode=snow&amp;challenge=${token}"`,
    );
    expect(page).toContain(`property="og:url" content="${url}"`);
    expect(page).toContain(`property="og:image" content="${url}/image.png?v=`);
    expect(page).toContain(`name="twitter:image" content="${url}/image.png?v=`);
    expect(page).toContain('name="twitter:card" content="summary_large_image"');
    expect(page.match(/<script>/g)).toHaveLength(1);
    expect(page).toContain("location.replace(");
    const city = racePage(source, token, card);
    expect(city).toContain("Порт Аврора · Ferrari 458 Italia");
    expect(city).toContain("01:32.732");
    expect(city).toContain(`href="${source}/race/?challenge=${token}"`);
  });
  it("рисует разные PNG для всего гаража и обновляет картинку после сохранения в аккаунте", async () => {
    const renders = new Set<string>();
    for (const { id } of vehicles) {
      const png = await renderRacePng({ ...card, vehicle: id, city: id !== 0 });
      expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(png.readUInt32BE(16)).toBe(1200);
      expect(png.readUInt32BE(20)).toBe(630);
      renders.add(png.toString("base64"));
    }
    expect(renders.size).toBe(vehicles.length);
    const png = await renderRacePng(card);
    expect(await renderRacePng({ ...card, code: "other" })).toBe(png);
    expect(
      (await renderRacePng({ ...card, nickname: "Пилот" })).equals(png),
    ).toBe(false);
    expect((await renderRacePng({ ...card, city: false })).equals(png)).toBe(
      false,
    );
    expect((await renderRacePng({ ...card, ms: 92733 })).equals(png)).toBe(
      false,
    );
  }, 20000);
  it("передаёт браузеру и боту одну страницу и не меняет политику скрипта", async () => {
    const page = racePage(source, token, card);
    const fetcher = vi.fn().mockResolvedValue(
      new Response(page, {
        headers: {
          "Content-Type": "text/html",
          "Content-Security-Policy":
            racePagePolicy +
            ", default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
        },
      }),
    );
    const res = mock();
    await handle(
      {
        method: "GET",
        url: path + "?token=drop",
        headers: { host: "go.playne.ru", cookie: "x", authorization: "x" },
      },
      res,
      fetcher,
    );
    expect(res.statusCode).toBe(200);
    expect(res.end.mock.calls[0][0].toString()).toBe(page);
    expect(res.setHeader).toHaveBeenCalledWith(
      "Content-Security-Policy",
      racePagePolicy,
    );
    const [target, options] = fetcher.mock.calls[0];
    expect(target).toBe(originPath);
    expect(options.headers).toEqual({
      "User-Agent": "Playne-Share-Gateway/1.0",
    });
    expect(options.redirect).toBe("error");
  });
  it.each(["GET", "HEAD"])(
    "загружает только метаданные для %s картинки",
    async (method) => {
      const fetcher = vi.fn().mockResolvedValue(Response.json(card));
      const res = mock(),
        renderer = vi.fn(renderRacePng);
      await handle(
        { method, url: path + "/image.png?v=grid-1" },
        res,
        fetcher,
        undefined,
        renderer,
      );
      expect(fetcher.mock.calls[0][0]).toBe(originPath + "/card");
      expect(renderer).toHaveBeenCalledWith(card);
      expect(res.statusCode).toBe(200);
      expect(res.setHeader).toHaveBeenCalledWith("Content-Type", "image/png");
      expect(res.end.mock.calls[0][0]).toBe(
        method === "GET" ? await renderRacePng(card) : undefined,
      );
    },
  );
  it("переживает таймаут и 503 без переключения на другой заезд", async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(Response.json(card));
    const res = mock();
    await handle(
      { method: "GET", url: path + "/image.png" },
      res,
      fetcher,
      undefined,
      renderRacePng,
    );
    expect(res.statusCode).toBe(200);
    expect(fetcher).toHaveBeenCalledTimes(3);
    for (const [request, options] of fetcher.mock.calls) {
      expect(request).toBe(originPath + "/card");
      expect(options.redirect).toBe("error");
    }
    const outage = vi.fn().mockRejectedValue(new Error("offline"));
    const failed = mock();
    await handle({ method: "GET", url: path }, failed, outage);
    expect(outage).toHaveBeenCalledTimes(3);
    expect(failed.statusCode).toBe(503);
  });

  it.each([404, 429])("не повторяет запрос после ответа %s", async (status) => {
    const fetcher = vi.fn().mockResolvedValue(new Response("", { status }));
    const res = mock();
    await handle({ method: "GET", url: path }, res, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(status === 404 ? 404 : 503);
  });

  it("не показывает недоступные, подменённые и просроченные карточки", async () => {
    const renderer = vi.fn();
    for (const upstream of [
      Response.json({ ...card, code: "other" }),
      Response.json({ ...card, ms: null }),
      new Response("", { status: 404 }),
    ]) {
      const res = mock();
      await handle(
        { method: "GET", url: path + "/image.png" },
        res,
        async () => upstream,
        undefined,
        renderer,
      );
      expect(res.statusCode).toBe(upstream.ok ? 503 : 404);
      expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-store");
    }
    expect(renderer).not.toHaveBeenCalled();
    const res = mock();
    await handle(
      { method: "GET", url: path },
      res,
      async () => new Response("", { status: 404 }),
    );
    expect(res.statusCode).toBe(404);
    expect(res.end.mock.calls[0][0]).toContain("Вызов недоступен");
  });
  it.each([
    path + "!",
    path + "/card",
    path + "/x/image.png",
    "/r/1234",
    "/api/race/links/" + card.code,
  ])("не проксирует %s", async (url) => {
    const res = mock(),
      fetcher = vi.fn();
    await handle({ method: "GET", url }, res, fetcher);
    expect(res.statusCode).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
