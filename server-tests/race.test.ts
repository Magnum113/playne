import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { buildApp } from "../server/app";
import { safeReturn } from "../server/scoring";
import {
  VERSION,
  CITY_VERSION,
  SNOW_MANUAL,
  CITY_MANUAL,
  SNOW_SUSPENSION,
  CITY_SUSPENSION,
  SNOW_CONTACT,
  CITY_CONTACT,
  ghostTrack,
} from "../rally/src/replay.js";

const database = process.env.TEST_DATABASE_URL;
const recording = "B".repeat(6581);
const slower = "A".repeat(1200) + "B".repeat(6137);

it("ограничивает адрес возврата на трассу после входа", () => {
  expect(safeReturn("/race")).toBe("/race/");
  expect(safeReturn("/race/")).toBe("/race/");
  expect(safeReturn("/race/?view=history")).toBe("/race/?view=history");
  const ghost = "/race/?ghost=aa553623-ba09-4308-87ee-dae849194fa2";
  expect(safeReturn(ghost)).toBe(ghost);
  for (const path of [
    "/race/?mode=snow",
    "/race/?mode=snow&view=history",
    ghost.replace("?", "?mode=snow&"),
    ghost.replace("ghost", "challenge"),
    ghost.replace("ghost", "mode=snow&challenge"),
  ])
    expect(safeReturn(path)).toBe(path);
  expect(safeReturn("/race/?mode=snow&view=//example.org")).toBe("/account/");
  expect(safeReturn("/race/?mode=snow&mode=snow")).toBe("/account/");
  expect(safeReturn(ghost + "&view=history")).toBe("/account/");
  expect(safeReturn("/race/?view=//example.org")).toBe("/account/");
  expect(safeReturn("/race/?ghost=abc")).toBe("/account/");
  expect(safeReturn("/race/?return=//example.org")).toBe("/account/");
  expect(safeReturn("/race/?claim=abc")).toBe("/account/");
  expect(safeReturn("/race/?challenge=abc")).toBe("/account/");
  expect(safeReturn(ghost.replace("ghost", "challenge") + "&next=evil")).toBe(
    "/account/",
  );
});

(database ? describe : describe.skip)(
  "Ралли с PostgreSQL и сессией Playne",
  () => {
    let admin: Pool, pool: Pool, app: Awaited<ReturnType<typeof buildApp>>;
    const schema = "race_" + randomBytes(6).toString("hex");
    const origin = "https://race.test";
    const cookie = (response: any) =>
      response.cookies.map((c: any) => c.name + "=" + c.value).join("; ");
    const get = (cookie: string, url: string) =>
      app.inject({ url, headers: { cookie } });
    const post = (cookie: string, url: string, body = {}) =>
      app.inject({
        url,
        method: "POST",
        headers: { cookie, origin },
        payload: { version: VERSION, ...body },
      });
    const guest = async () => cookie(await get("", "/api/race/leaderboard"));
    const login = async (
      browser: string,
      name: string,
      claim?: string,
      snow = false,
    ) => {
      const params = new URLSearchParams();
      if (snow) params.set("mode", "snow");
      if (claim) params.set("claim", claim);
      const target = "/race/" + (params.size ? "?" + params : "");
      const flow = await get(
        browser,
        "/api/auth/yandex/start?return=" + encodeURIComponent(target),
      );
      const state = new URL(flow.headers.location!).searchParams.get("state");
      const result = await get(
        browser,
        "/api/auth/yandex/callback?state=" + state + "&code=" + name,
      );
      expect(result.headers.location).toBe(
        target + (params.size ? "&" : "?") + "auth=success",
      );
      return cookie(result);
    };
    async function start(browser: string, age = true, setup = {}) {
      const res = await post(browser, "/api/race/start", setup);
      expect(res.statusCode).toBe(200);
      const { id } = res.json();
      if (age)
        await pool.query(
          "UPDATE playne_race_runs SET started_at=now()-interval '2 minutes' WHERE id=$1",
          [id],
        );
      return id as string;
    }
    const finish = (browser: string, id: string, keys: string) =>
      post(browser, "/api/race/" + id + "/finish", {
        recording: keys,
        ms: 1,
        place: 1,
        peak: 500,
      });

    beforeEach(async () => {
      admin = new Pool({ connectionString: database });
      await admin.query("CREATE SCHEMA " + schema);
      pool = new Pool({
        connectionString: database,
        options: "-c search_path=" + schema + ",public",
      });
      const sql = readFileSync(
        new URL("../server/schema.sql", import.meta.url),
        "utf8",
      );
      await pool.query(sql);
      await pool.query(sql);
      app = await buildApp(
        pool,
        {
          origin,
          yandexId: "test",
          yandexSecret: "test",
          redirect: origin + "/api/auth/yandex/callback",
          secure: false,
          revision: "race-test",
        },
        async (url, options) => {
          if (String(url).includes("/token")) {
            return Response.json({
              access_token: (options?.body as URLSearchParams).get("code"),
            });
          }
          const id = new Headers(options?.headers)
            .get("Authorization")!
            .split(" ")[1];
          return Response.json({
            client_id: "test",
            id,
            first_name: id,
            last_name: "Test",
          });
        },
      );
    });
    afterEach(async () => {
      await app?.close();
      await pool?.end();
      await admin?.query("DROP SCHEMA " + schema + " CASCADE");
      await admin?.end();
    });

    it("открывает по ссылке только выбранный финиш, в том числе после смены рекорда", async () => {
      const browser = await guest();
      const id = await start(browser);
      const create = "/api/race/" + id + "/challenge";
      const read = "/api/race/challenges/";
      const outsider = await login(await guest(), "Rival");
      expect((await post(browser, create)).statusCode).toBe(404);
      expect((await finish(browser, id, slower)).statusCode).toBe(200);
      expect((await post(outsider, create)).statusCode).toBe(404);
      expect((await get("", read + id)).statusCode).toBe(404);
      const first = await post(browser, create);
      expect(first.statusCode).toBe(200);
      const { token, expiresAt, url, imageUrl } = first.json();
      const path = new URL(url).pathname;
      const code = path.split("/").pop();
      expect(url).toBe(origin + path);
      expect(path).toMatch(/^\/api\/race\/links\/[\w-]{12}$/);
      expect(imageUrl).toContain(url + "/image.png?v=");
      const landing = await get("", path);
      expect(landing.statusCode).toBe(200);
      expect(landing.headers["content-type"]).toContain("text/html");
      expect(landing.headers["content-security-policy"]).toContain(
        "script-src 'sha256-",
      );
      expect(landing.body).toContain("mode=snow&amp;challenge=" + token);
      expect(landing.body).toContain(
        'property="og:image" content="' + imageUrl + '"',
      );
      expect(landing.body).not.toContain(id);
      expect((await get("", path + "/card")).json()).toEqual({
        code,
        nickname: "Гость",
        ms: 61140,
        vehicle: 0,
        city: false,
      });
      const png = await get("", path + "/image.png");
      expect(png.statusCode).toBe(200);
      expect(png.headers["content-type"]).toBe("image/png");
      expect(png.headers["cache-control"]).toContain("no-store");
      expect(png.rawPayload.readUInt32BE(16)).toBe(1200);
      expect(png.rawPayload.readUInt32BE(20)).toBe(630);
      expect((await get("", "/api/race/links/" + token)).statusCode).toBe(404);
      expect(token).toBeTruthy();
      expect(token).not.toBe(id);
      expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now());
      const replay = await get("", read + token);
      expect(replay.headers["cache-control"]).toContain("no-store");
      expect(replay.json()).toEqual({
        nickname: "Гость",
        ms: 61140,
        vehicle: 0,
        version: VERSION,
        frames: expect.any(String),
      });
      expect((await get("", "/api/race/" + id + "/ghost")).statusCode).toBe(
        404,
      );
      const owner = await login(browser, "Pilot", id);
      expect((await post(browser, create)).statusCode).toBe(404);
      expect((await post(outsider, create)).statusCode).toBe(404);
      expect((await post(owner, create)).json()).toMatchObject({
        token,
        url,
        imageUrl,
        expiresAt: null,
      });
      const linked = await get("", path + "/card");
      expect(linked.json().nickname).toBe(
        (await get(owner, "/api/race/leaderboard")).json().nickname,
      );
      expect(
        (await get("", path + "/image.png")).rawPayload.equals(png.rawPayload),
      ).toBe(false);
      const next = await start(owner);
      expect((await finish(owner, next, recording)).json().best.id).toBe(next);
      expect(
        (await get(outsider, "/api/race/" + id + "/ghost")).statusCode,
      ).toBe(404);
      expect((await get("", read + token)).json()).toEqual({
        ...replay.json(),
        nickname: (await get(owner, "/api/race/leaderboard")).json().nickname,
      });
      expect((await get("", read + next)).statusCode).toBe(404);
      expect((await get("", read + "invalid")).statusCode).toBe(404);
      expect(
        (await post(outsider, "/api/race/" + next + "/challenge")).statusCode,
      ).toBe(404);
      await pool.query(
        "DELETE FROM playne_users WHERE id=(SELECT owner_id FROM playne_race_runs WHERE id=$1)",
        [id],
      );
      expect((await get("", read + token)).statusCode).toBe(404);
      for (const suffix of ["", "/card", "/image.png"])
        expect((await get("", path + suffix)).statusCode).toBe(404);
    });

    it("закрывает гостевой вызов через сутки даже до фоновой очистки", async () => {
      const b = await guest(),
        id = await start(b);
      await finish(b, id, recording);
      const path = "/api/race/" + id + "/challenge";
      const { token, url } = (await post(b, path)).json();
      const link = new URL(url).pathname;
      expect((await get("", link)).statusCode).toBe(200);
      expect(token).toBeTruthy();
      await pool.query(
        "UPDATE playne_race_runs SET started_at=now()-interval '25 hours' WHERE id=$1",
        [id],
      );
      expect((await get("", "/api/race/challenges/" + token)).statusCode).toBe(
        404,
      );
      expect((await post(b, path)).statusCode).toBe(404);
      for (const suffix of ["", "/card", "/image.png"])
        expect((await get("", link + suffix)).statusCode).toBe(404);
    });

    it("требует текущую версию, источник, браузер, время и подтверждённый финиш", async () => {
      const b = await guest();
      expect(
        (
          await app.inject({
            url: "/api/race/start",
            method: "POST",
            payload: { version: VERSION },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (await post(b, "/api/race/start", { version: 0 })).statusCode,
      ).toBe(409);
      expect((await get(b, "/api/race/leaderboard?mine=1")).statusCode).toBe(
        401,
      );
      expect(
        (await finish(b, await start(b, false), recording)).statusCode,
      ).toBe(422);
      const id = await start(b);
      expect((await finish(await guest(), id, recording)).statusCode).toBe(404);
      expect((await finish(b, id, "B!".repeat(3000))).statusCode).toBe(400);
      expect((await finish(b, id, "A".repeat(6581))).statusCode).toBe(422);
      expect((await finish(b, id, recording + "AAA")).statusCode).toBe(422);
      expect((await finish(b, id, "A".repeat(36100))).statusCode).toBe(400);
      expect((await get(b, "/api/race/leaderboard")).json().items).toEqual([]);
    });

    it("связывает только свой гостевой заезд через callback, фильтрует личную историю и воспроизводит рекорд", async () => {
      const b = await guest(),
        id = await start(b);
      const result = await finish(b, id, slower);
      expect(result.json()).toMatchObject({
        ms: 61140,
        place: 4,
        saved: false,
        best: null,
      });
      expect((await get(b, "/api/race/" + id + "/ghost")).statusCode).toBe(404);
      const other = await login(await guest(), "Two", id);
      expect((await get(other, "/api/race/leaderboard")).json().total).toBe(0);
      const signed = await login(b, "One", id);
      expect((await get(signed, "/api/account")).json().raceBestMs).toBe(61140);
      const leaders = (await get(signed, "/api/race/leaderboard")).json();
      expect(leaders.best).toMatchObject({
        id,
        ms: 61140,
        rank: 1,
        mine: true,
      });
      const newId = await start(signed);
      expect((await finish(other, newId, recording)).statusCode).toBe(404);
      const res = await finish(signed, newId, recording);
      expect(res.json()).toMatchObject({
        id: newId,
        ms: 54835,
        place: 3,
        saved: true,
        best: { id: newId, rank: 1 },
      });
      expect((await finish(signed, newId, slower)).json()).toEqual(res.json());
      const publicRows = (await get("", "/api/race/leaderboard")).json();
      expect(publicRows.items).toHaveLength(1);
      expect(publicRows.items[0].mine).toBe(false);
      expect(publicRows.items[0]).not.toHaveProperty("owner_id");
      expect((await get(other, "/api/race/" + id + "/ghost")).statusCode).toBe(
        404,
      );
      expect((await get(signed, "/api/race/" + id + "/ghost")).statusCode).toBe(
        200,
      );
      const mine = (await get(signed, "/api/race/leaderboard?mine=1")).json();
      expect(mine.items.map((row: any) => row.id)).toEqual([newId, id]);
      const replay = (await get(other, "/api/race/" + newId + "/ghost")).json();
      const track = ghostTrack(
        new Float32Array(
          Uint8Array.from(Buffer.from(replay.frames, "base64")).buffer,
        ),
        replay.ms,
      );
      expect(track(0).z).toBe(-60);
      expect(track(5).v).toBeGreaterThan(30);
      expect(track(54.835).z).toBe(-2460);
      expect(track(55).finished).toBe(true);
      const second = await start(other);
      expect((await finish(other, second, recording)).json().best.rank).toBe(1);
      expect(
        (await get("", "/api/race/leaderboard"))
          .json()
          .items.map((r: any) => r.rank),
      ).toEqual([1, 1]);
      expect(
        (await pool.query("SELECT count(*)::int AS n FROM playne_games"))
          .rows[0].n,
      ).toBe(0);
      expect(
        (await post(signed, "/api/account/delete", { confirmation: "delete" }))
          .statusCode,
      ).toBe(200);
      expect((await get("", "/api/race/" + newId + "/ghost")).statusCode).toBe(
        404,
      );
      expect((await get("", "/api/race/leaderboard")).json().total).toBe(1);
    });
    it("проверяет ручное управление и сохраняет старые заезды вне нового рейтинга", async () => {
      const signed = await login(await guest(), "Driver");
      for (const [mode, version, vehicle, ms, archived, keys] of [
        ["port", CITY_MANUAL, 1, 93188, CITY_VERSION, "B".repeat(9744)],
        ["snow", SNOW_MANUAL, 5, 55313, VERSION, recording],
      ] as const) {
        const path = "/api/race/leaderboard?version=" + version;
        const prior = await start(signed, true, {
          version: archived,
          vehicle: 5,
        });
        expect(
          (
            await post(signed, "/api/race/" + prior + "/finish", {
              version: archived,
              recording: keys,
            })
          ).statusCode,
        ).toBe(200);
        expect((await get(signed, path)).json().total).toBe(0);
        const id = await start(signed, true, { version, vehicle });
        const endpoint = "/api/race/" + id + "/finish";
        expect(
          (await post(signed, endpoint, { version, recording: keys }))
            .statusCode,
        ).toBe(422);
        const sequence = readFileSync(
          new URL("../rally/test/input/" + mode + ".txt", import.meta.url),
          "utf8",
        ).replace(/\s/g, "");
        const checked = await post(signed, endpoint, {
          version,
          vehicle: 10,
          recording: sequence,
          ms: 1,
        });
        expect(checked.json()).toMatchObject({
          ms,
          vehicle,
          saved: true,
          place: 1,
          best: { id, rank: 1 },
        });
        const board = (await get("", path)).json();
        expect(board.items).toHaveLength(1);
        expect(board.items[0]).toMatchObject({ id, vehicle, ms });
        const mine = (await get(signed, path + "&mine=1")).json();
        expect(mine.items.map((row: any) => [row.id, row.version])).toEqual([
          [id, version],
          [prior, archived],
        ]);
        const ghost = (await get("", "/api/race/" + id + "/ghost")).json();
        const track = ghostTrack(
          new Float32Array(
            Uint8Array.from(Buffer.from(ghost.frames, "base64")).buffer,
          ),
          ghost.ms,
          ghost.version,
        );
        expect(track(4).rollFR).toBeGreaterThan(50);
        if (version === CITY_MANUAL) expect(track(5.3).buttons & 16).toBe(16);
        expect(track(ms / 1000).finished).toBe(true);
      }
      expect((await get(signed, "/api/account")).json()).toMatchObject({
        cityBestMs: 93188,
        raceBestMs: 55313,
      });
    });

    it.each([
      ["port", CITY_SUSPENSION, 1, 92627, CITY_MANUAL],
      ["snow", SNOW_SUSPENSION, 5, 55448, SNOW_MANUAL],
      ["port", CITY_CONTACT, 1, 92627, CITY_MANUAL],
      ["snow", SNOW_CONTACT, 5, 55448, SNOW_MANUAL],
    ] as const)(
      "сохраняет заезд %s v%i после входа и открывает вызов с физикой кузова",
      async (mode, version, vehicle, ms, older) => {
        const path = "/api/race/leaderboard?version=" + version;
        const browser = await guest();
        const id = await start(browser, true, { version, vehicle });
        const read = (file: string) =>
          readFileSync(
            new URL("../rally/test/input/" + file + ".txt", import.meta.url),
            "utf8",
          ).replace(/\s/g, "");
        const run = await post(browser, "/api/race/" + id + "/finish", {
          version,
          ms: 1,
          vehicle: 10,
          recording: read(mode === "snow" ? "snow-v5" : "port-v6"),
        });
        expect(run.json()).toMatchObject({
          version,
          vehicle,
          ms,
          saved: false,
          best: null,
        });
        const replay = "/api/race/" + id + "/ghost";
        expect((await get("", replay)).statusCode).toBe(404);
        const snow = mode === "snow";
        const signed = await login(browser, "Pilot" + version, id, snow);
        const board = (await get(signed, path)).json();
        expect(board.best).toMatchObject({
          id,
          vehicle,
          ms,
          rank: 1,
          mine: true,
        });
        // Ранее отправленный UUID сохраняется при первом получении короткой ссылки.
        const oldLink = await pool.query(
          "UPDATE playne_race_runs SET challenge_id=gen_random_uuid() WHERE id=$1 RETURNING challenge_id",
          [id],
        );
        const share = () => post(signed, "/api/race/" + id + "/challenge");
        const [one, two] = await Promise.all([share(), share()]);
        const { token, url } = one.json();
        expect(token).toBe(oldLink.rows[0].challenge_id);
        expect(two.json()).toEqual(one.json());
        const short = new URL(url).pathname;
        const landing = await get("", short);
        expect(landing.body).toContain(
          origin +
            "/race/?" +
            (snow ? "mode=snow&amp;" : "") +
            "challenge=" +
            token,
        );
        expect((await get("", short + "/card")).json()).toMatchObject({
          vehicle,
          ms,
          city: !snow,
        });
        const incoming = await get("", "/api/race/challenges/" + token);
        expect(incoming.json()).toMatchObject({ vehicle, version, ms });
        const earlier = await start(signed, true, { version: older, vehicle });
        const previous = await post(
          signed,
          "/api/race/" + earlier + "/finish",
          {
            version: older,
            recording: read(mode),
          },
        );
        expect(previous.statusCode).toBe(200);
        const history = (await get(signed, path + "&mine=1")).json();
        expect(history.items.map((row: any) => [row.id, row.version])).toEqual([
          [earlier, older],
          [id, version],
        ]);
        expect((await get(signed, path)).json().items).toHaveLength(1);
        expect(
          (await get(signed, "/api/account")).json()[
            snow ? "raceBestMs" : "cityBestMs"
          ],
        ).toBe(ms);
        const ghost = (await get("", replay)).json();
        expect(ghost).toMatchObject({ ms, version, vehicle });
        const at = ghostTrack(
          new Float32Array(
            Uint8Array.from(Buffer.from(ghost.frames, "base64")).buffer,
          ),
          ghost.ms,
          ghost.version,
        );
        expect(at(5.3).travelFR).toEqual(expect.any(Number));
        expect(at(ms / 1000).damage).toBeGreaterThan(0);
        if (!snow) {
          expect(at(5.3).buttons & 16).toBe(16);
          expect(at(ms / 1000).sideR).toBeGreaterThan(0.1);
        }
      },
    );

    it("проверяет модель на старте и разделяет лучшие времена и повторы двух трасс", async () => {
      const b = await guest();
      const version = CITY_VERSION;
      const city = "/api/race/leaderboard?version=" + version;
      expect((await get(b, "/api/race/leaderboard?version=9")).statusCode).toBe(
        409,
      );
      for (const vehicle of [0, -1, 11, 1.5, "1"]) {
        expect(
          (await post(b, "/api/race/start", { version, vehicle })).statusCode,
        ).toBe(400);
      }
      const id = await start(b, true, { version, vehicle: 5 });
      const path = "/api/race/" + id + "/finish";
      const cityRun = "B".repeat(9744);
      expect((await finish(b, id, cityRun)).statusCode).toBe(404);
      expect((await post(b, path, { version, recording })).statusCode).toBe(
        422,
      );
      const done = await post(b, path, {
        version,
        recording: cityRun,
        vehicle: 10,
        ms: 1,
      });
      expect(done.json()).toMatchObject({
        ms: 81196,
        place: 3,
        saved: false,
        vehicle: 5,
      });
      expect((await get(b, city)).json().items).toEqual([]);
      const first = await login(b, "Three", id);
      const record = (await get(first, city)).json().best;
      expect(record).toMatchObject({ id, rank: 1, vehicle: 5, ms: 81196 });
      expect((await get(first, "/api/race/leaderboard")).json().best).toBe(
        null,
      );
      expect((await get(first, "/api/account")).json()).toMatchObject({
        raceBestMs: null,
        cityBestMs: 81196,
      });

      const b2 = await guest(),
        snow = await start(b2, true, { vehicle: 8 });
      expect((await finish(b2, snow, recording)).statusCode).toBe(200);
      const same = await login(b2, "Three", snow, true);
      expect((await get(same, "/api/account")).json()).toMatchObject({
        raceBestMs: 54835,
        cityBestMs: 81196,
      });
      expect(
        (await get(same, city + "&mine=1")).json().items.map((v: any) => v.id),
      ).toEqual([id]);
      expect(
        (await get(same, "/api/race/leaderboard?mine=1"))
          .json()
          .items.map((v: any) => v.id),
      ).toEqual([snow]);
      expect(
        (await get("", "/api/race/" + snow + "/ghost")).json(),
      ).toMatchObject({ version: VERSION, vehicle: 8 });
      const replay = (await get("", "/api/race/" + id + "/ghost")).json();
      expect(replay).toMatchObject({ id, version, vehicle: 5 });
      const data = new Float32Array(
        Uint8Array.from(Buffer.from(replay.frames, "base64")).buffer,
      );
      const at = ghostTrack(data, replay.ms, version);
      expect(at(0).s).toBe(0);
      expect(at(58).s).toBeGreaterThan(2000);
      expect(at(82).s).toBeCloseTo(4000, 2);
      expect(() => ghostTrack(data, replay.ms, VERSION)).toThrow();
    });
  },
);
