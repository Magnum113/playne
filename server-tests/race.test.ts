import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { deflateSync } from "node:zlib";
import { settings as gpSettings } from "../rally/src/gp/spec.js";
import { boardKey, GP_VERSION } from "../rally/src/gp/replay.js";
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
  CITY_BATTLE,
  byCircuit,
  SNOW_BATTLE,
  ghostTrack,
  verifyRun,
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
    "/race/?mode=snow&battle=1",
    "/race/?battle=1&view=history",
    "/race/?battle=1&circuit=monaco",
    "/race/?battle=1&circuit=monaco&view=history",
    ghost.replace("?", "?battle=1&circuit=singapore&"),
    ghost.replace("?", "?battle=1&"),
    ghost.replace("?", "?mode=snow&battle=1&"),
    ghost.replace("?", "?mode=snow&"),
    ghost.replace("ghost", "challenge"),
    ghost.replace("ghost", "mode=snow&challenge"),
  ])
    expect(safeReturn(path)).toBe(path);
  expect(safeReturn("/race/?mode=snow&view=//example.org")).toBe("/account/");
  for (const route of ["unknown", "port", "snow", "monaco&next=//example.org", "monaco&circuit=spa"]) {
    expect(safeReturn("/race/?battle=1&circuit=" + route)).toBe("/account/");
  }
  expect(safeReturn("/race/?battle=1&mode=snow")).toBe("/account/");
  expect(safeReturn("/race/?battle=1&battle=1")).toBe("/account/");
  expect(safeReturn("/race/?battle=1&next=//example.org")).toBe("/account/");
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
      battle = false,
      circuit = "",
    ) => {
      const params = new URLSearchParams();
      if (snow) params.set("mode", "snow");
      if (battle) params.set("battle", "1");
      if (circuit) params.set("circuit", circuit);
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

    const readRace = (file: string) =>
      readFileSync(
        new URL("../rally/test/input/" + file + ".txt", import.meta.url),
        "utf8",
      ).replace(/\s/g, "");

    it("сверяет запись Гран-при, привязывает её после входа и отдаёт ровно одного соперника команды", async () => {
      const browser = await guest(),
        stranger = await guest();
      const setup = gpSettings({ vehicle: 11, track: "monza", laps: 1 });
      const version = GP_VERSION;
      const board = "/api/race/gp/leaders?key=" + boardKey(setup);
      const begin = "/api/race/gp/start";
      expect(
        (await post(browser, begin, { version, setup: { ...setup, vehicle: 1 } }))
          .statusCode,
      ).toBe(400);
      expect(
        (
          await post(browser, begin, {
            version,
            setup: { ...setup, track: "port" },
          })
        ).statusCode,
      ).toBe(400);
      const start = await post(browser, begin, { setup, version });
      expect(start.statusCode).toBe(200);
      const { id, rivals } = start.json();
      expect(rivals).toEqual([]);
      const path = "/api/race/gp/" + id;
      const input = { version, recording: readRace("gp-monza"), ms: 8, place: 1 };
      expect((await post(browser, path + "/finish", input)).statusCode).toBe(422);
      await pool.query(
        "UPDATE playne_gp_runs SET started_at=now()-interval '3 minutes' WHERE id=$1",
        [id],
      );
      expect((await post(stranger, path + "/finish", input)).statusCode).toBe(404);
      expect(
        (await post(browser, path + "/finish", { ...input, recording: "AQ==" }))
          .statusCode,
      ).toBe(400);
      expect(
        (await post(browser, path + "/finish", { ...input, encoding: "deflate" }))
          .statusCode,
      ).toBe(400);
      const packed = deflateSync(Buffer.from(input.recording, "base64")).toString(
        "base64",
      );
      const complete = await post(browser, path + "/finish", {
        version,
        recording: packed,
        encoding: "deflate",
      });
      expect(complete.statusCode).toBe(200);
      const result = complete.json();
      expect(result).toMatchObject({
        signedIn: false,
        ms: 102898,
        place: 4,
        stops: 0,
        peak: 311,
      });
      expect((await post(browser, path + "/finish", input)).json()).toEqual(result);
      expect((await get(browser, board)).json().rows).toEqual([]);
      expect((await get(browser, "/api/race/gp/replay/" + id)).statusCode).toBe(
        404,
      );
      expect((await post(stranger, path + "/challenge")).statusCode).toBe(404);
      const invite = await post(browser, path + "/challenge");
      expect(invite.statusCode).toBe(200);
      const { url, token, expiresAt, imageUrl } = invite.json();
      expect(expiresAt).toBeTruthy();
      const u = new URL(url);
      const page = await get(stranger, u.pathname);
      expect(page.body).toContain(
        "?mode=formula&amp;circuit=monza&amp;car=11&amp;duel=" + token,
      );
      expect(page.body).toContain("Ferrari SF-26");
      const image = await get(stranger, new URL(imageUrl).pathname);
      expect(image.headers["content-type"]).toContain("image/png");
      expect(image.rawPayload.readUInt32BE(16)).toBe(1200);
      const card = (await get("", u.pathname + "/card")).json();
      expect(card.gp).toMatchObject({
        course: "Монца",
        mode: "formula",
        distance: "1 круг",
      });
      expect(card.frames).toBeUndefined();
      const playback = (await get(stranger, "/api/race/gp/duel/" + token)).json();
      expect(playback).toMatchObject({ id, name: "Гость", setup, ms: result.ms });
      expect(playback.frames.length).toBeGreaterThan(1000);
      const claim = "/race/?mode=formula&circuit=monza&car=11&gpclaim=" + id;
      expect(safeReturn(claim)).toBe(claim);
      expect(safeReturn(claim + "&extra=1")).toBe("/account/");
      const sign = async (b: string, who: string) => {
        const flow = await get(
          b,
          "/api/auth/yandex/start?surface=race&return=" + encodeURIComponent(claim),
        );
        const state = new URL(flow.headers.location!).searchParams.get("state");
        const cb = await get(
          b,
          "/api/auth/yandex/callback?state=" + state + "&code=" + who,
        );
        expect(cb.headers.location).toBe(claim + "&auth=success");
        return cookie(cb);
      };
      const other = await sign(stranger, "Other");
      expect((await get(other, board)).json().rows).toEqual([]);
      const owner = await sign(browser, "Racer");
      const leaders = (await get(owner, board)).json();
      expect(leaders.best).toBe(result.ms);
      expect(leaders.rows).toHaveLength(1);
      expect(leaders.rows[0]).toMatchObject({ id, rank: 1, vehicle: 11 });
      expect(
        (await get(other, board.replace("monza", "spa"))).json().rows,
      ).toHaveLength(0);
      expect(
        (await get(other, board.replace("dry", "mixed"))).json().rows,
      ).toHaveLength(0);
      expect((await get(other, "/api/race/gp/replay/" + id)).json().frames).toBe(
        playback.frames,
      );
      // Older completed runs have the same pose layout. Their leaderboard,
      // direct challenge and public preview must survive an input version bump.
      await pool.query("UPDATE playne_gp_runs SET version=1 WHERE id=$1", [id]);
      expect((await get(owner, board)).json().rows[0].id).toBe(id);
      expect((await get(stranger, u.pathname)).body).toContain(token);
      expect((await get(other, "/api/race/gp/replay/" + id)).json().frames).toBe(
        playback.frames,
      );
      expect((await get(other, "/api/race/gp/duel/" + token)).json().id).toBe(id);
      expect((await post(owner, path + "/challenge")).json().token).toBe(token);
      expect((await post(browser, begin, { setup, version: 1 })).statusCode).toBe(
        409,
      );
      const join = async (b: string, vehicle: number, ghost?: string) =>
        (
          await post(b, begin, { version, setup: { ...setup, vehicle }, ghost })
        ).json().rivals;
      expect(await join(owner, 12)).toHaveLength(0);
      expect(await join(other, 11)).toHaveLength(0);
      expect(await join(other, 13, id)).toHaveLength(0);
      const grid = await join(other, 12);
      expect(grid).toHaveLength(1);
      expect(grid[0]).toMatchObject({ id, vehicle: 11, ms: result.ms });
      expect(Object.keys(grid[0]).sort()).toEqual([
        "frames",
        "id",
        "ms",
        "name",
        "vehicle",
      ]);
    });

    it("набирает с конца по одному заезду на игрока и убирает себя и выбранного призрака", async () => {
      const version = SNOW_CONTACT;
      const setup = { version, vehicle: 5, grid: true };
      const good = await verifyRun(
        readRace("snow-v5"),
        async () => {},
        version,
        5,
      );
      const pilot = await login(await guest(), "Current");
      const begin = async (extra = {}) => {
        const res = await post(pilot, "/api/race/start", {
          ...setup,
          ...extra,
        });
        expect(res.statusCode).toBe(200);
        const { id, rivals } = res.json();
        const saved = await pool.query(
          "SELECT rival_ids FROM playne_race_runs WHERE id=$1",
          [id],
        );
        expect(rivals).toHaveLength(saved.rows[0].rival_ids.length);
        for (const entry of rivals) {
          expect(Object.keys(entry).sort()).toEqual([
            "line",
            "ms",
            "nickname",
            "vehicle",
          ]);
          expect(Buffer.from(entry.line, "base64").length).toBeLessThan(
            good!.frames.byteLength / 3,
          );
        }
        return saved.rows[0].rival_ids;
      };
      const seed = async (
        browser: string,
        ms: number,
        vehicle: number,
        v = version,
      ) => {
        const id = await start(browser, true, { version: v, vehicle });
        const data = await pool.query(
          "UPDATE playne_race_runs SET elapsed_ms=$2,completed_at=now(),peak_kmh=150,place=2,frames=$3,challenge_id=gen_random_uuid() WHERE id=$1 RETURNING challenge_id",
          [
            id,
            ms,
            Buffer.from(
              good!.frames.buffer,
              good!.frames.byteOffset,
              good!.frames.byteLength,
            ),
          ],
        );
        return { id, invite: data.rows[0].challenge_id };
      };
      await seed(pilot, 58000, 5);
      const friend = await login(await guest(), "Friend");
      await seed(friend, 58000, 10, CITY_CONTACT);
      expect(await begin()).toEqual([]);
      const old = await seed(friend, 57000, 4);
      const current = await seed(friend, 55488, 6);
      expect(await begin()).toEqual([current.id]);
      expect(await begin({ invite: old.invite })).toEqual([]);
      expect(await begin({ ghost: old.id })).toEqual([]);
      const others = [];
      for (let j = 0; j < 3; j++)
        others.push(
          (await seed(await login(await guest(), "Test" + j), 55460 + j, 1 + j))
            .id,
        );
      expect(await begin()).toEqual([current.id, others[2], others[1]]);
      expect(await begin({ ghost: current.id })).toEqual([...others].reverse());
      expect(await begin({ invite: old.invite })).toEqual(
        [...others].reverse(),
      );
      for (const bad of [
        { ghost: current.id, invite: old.invite },
        { ghost: "x" },
        { invite: 1 },
        { grid: false },
        { version: SNOW_SUSPENSION },
      ])
        expect(
          (await post(pilot, "/api/race/start", { ...setup, ...bad }))
            .statusCode,
        ).toBeGreaterThanOrEqual(400);
    });

    // Эти сценарии пересчитывают несколько полных заездов на 120 Гц.
    // На общем CI-раннере их длительность зависит от нагрузки соседних тестов.
    const replayTimeout = { timeout: 15_000 };
    it("проверяет финиш на механике с тремя записями, контактом и изменением рейтинга после старта", replayTimeout, async () => {
      const version = SNOW_CONTACT,
        vehicle = 5;
      const finishRun = (browser: string, id: string, recording: string) =>
        post(browser, "/api/race/" + id + "/finish", {
          version,
          recording,
          place: 1,
          ms: 1,
          rivals: [],
        });
      const original = readRace("snow-v5"),
        packed = readRace("snow-grid-manual");
      for (const name of ["Sun", "Moon", "Star"]) {
        const browser = await login(await guest(), name);
        const id = await start(browser, true, { version, vehicle });
        expect((await finishRun(browser, id, original)).json().ms).toBe(55448);
      }
      const pilot = await login(await guest(), "Current");
      const setup = { version, vehicle, grid: true };
      const base = await start(pilot, true, { version, vehicle });
      expect((await finishRun(pilot, base, packed)).statusCode).toBe(409);
      const id = await start(pilot, false, setup);
      expect((await finishRun(pilot, id, original)).statusCode).toBe(409);
      expect((await finishRun(pilot, id, "!M___A")).statusCode).toBe(400);
      // Время проверяется по развёрнутым шагам, а не длине строки.
      await pool.query(
        "UPDATE playne_race_runs SET started_at=now()-interval '30 seconds' WHERE id=$1",
        [id],
      );
      expect((await finishRun(pilot, id, packed)).statusCode).toBe(422);
      await pool.query(
        "UPDATE playne_race_runs SET started_at=now()-interval '90 seconds' WHERE id=$1",
        [id],
      );
      const next = await login(await guest(), "Later");
      const later = await start(next, true, { version, vehicle });
      await pool.query(
        "UPDATE playne_race_runs SET elapsed_ms=85000,completed_at=now(),peak_kmh=99,place=4,frames=$2 WHERE id=$1",
        [later, Buffer.alloc(40)],
      );
      const finished = await finishRun(pilot, id, packed);
      expect(finished.statusCode).toBe(200);
      expect(finished.json()).toMatchObject({
        ms: 60163,
        peak: 155,
        place: 4,
        saved: true,
        vehicle,
      });
      expect((await finishRun(pilot, id, packed)).json().ms).toBe(60163);
      expect((await get("", "/api/race/" + id + "/ghost")).json().ms).toBe(
        60163,
      );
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
    it("проверяет ручное управление и сохраняет старые заезды вне нового рейтинга", replayTimeout, async () => {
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

    it.each([
      ["port", CITY_BATTLE, CITY_CONTACT, 1, 100736],
      ["snow", SNOW_BATTLE, SNOW_CONTACT, 0, 63310],
    ] as const)(
      "проверяет бой %s, разделяет рейтинги, сохраняет результат после входа и передаёт режим в вызове",
      async (name, version, classic, vehicle, ms) => {
        const browser = await guest();
        const snow = name === "snow";
        const path = "/api/race/leaderboard?version=";
        const setup = { version, vehicle, grid: true };
        const id = await start(browser, true, setup);
        const fixture = readFileSync(new URL("../rally/test/input/" + name + "-battle.txt", import.meta.url), "utf8").trim();
        const endpoint = "/api/race/" + id + "/finish";
        const old = await start(browser, true, { ...setup, version: classic });
        expect((await post(browser, "/api/race/" + old + "/finish", {
          version: classic, recording: fixture,
        })).statusCode).toBe(400);
        expect((await post(browser, endpoint, {
          version, recording: "B".repeat(6800),
        })).statusCode).toBe(400);
        const result = await post(browser, endpoint, {
          version, recording: fixture, place: 1, vehicle: 10, ms: 31000,
        });
        expect(result.json()).toMatchObject({ version, vehicle, ms, place: 3, saved: false });
        expect((await get("",path+version)).json().total).toBe(0);
        const signed=await login(browser,"CombatPilot"+version,id,snow,true);
        const board = (await get(signed,path+version)).json();
        expect(board.best).toMatchObject({id,vehicle,ms,mine:true,rank:1});
        expect((await get(signed,path+classic)).json().total).toBe(0);
        expect((await get(signed,path+classic+"&mine=1")).json().total).toBe(0);
        expect((await get(signed,path+version+"&mine=1")).json().items).toHaveLength(1);
        const account=(await get(signed,"/api/account")).json();
        expect(account[snow?"snowBattleMs":"cityBattleMs"]).toBe(ms);
        expect(account[snow?"raceBestMs":"cityBestMs"]).toBeNull();
        const share=await post(signed,"/api/race/"+id+"/challenge");
        const {token,url}=share.json();
        const short=new URL(url).pathname;
        const landing=await get("",short);
        expect(landing.body).toContain("/race/?"+(snow?"mode=snow&amp;":"")+"battle=1&amp;challenge="+token);
        expect((await get("",short+"/card")).json()).toMatchObject({city:!snow,battle:true,vehicle,ms});
        expect((await get("","/api/race/challenges/"+token)).json()).toMatchObject({version,ms,vehicle});
        const other=await guest();
        const retry=await post(other,"/api/race/start",setup);
        expect(retry.json().rivals).toEqual([]);
      }
    );

    it("бой на автодромах сохраняет трассу при входе, в профиле, в таблице и в вызове", async () => {
      const browser = await guest();
      const version = byCircuit("monaco")!.version;
      const vehicle = 1, ms = 92406;
      const id = await start(browser, true, { version, vehicle, grid: true });
      const recording = readFileSync(new URL("../rally/test/input/monaco-battle.txt", import.meta.url), "utf8").trim();
      const result = await post(browser, "/api/race/" + id + "/finish", { version, recording });
      expect(result.json()).toMatchObject({ version, vehicle, ms, place: 1, saved: false });
      const path = "/api/race/leaderboard?version=";
      await login(browser, "Traces", id, false, true, "spa");
      expect((await get("", path + version)).json().total).toBe(0);
      const signed = await login(browser, "Traces", id, false, true, "monaco");
      expect((await get(signed, path + version)).json().best).toMatchObject({ id, vehicle, ms, mine: true });
      for (const other of [CITY_CONTACT, CITY_BATTLE, SNOW_BATTLE, byCircuit("spa")!.version]) {
        expect((await get(signed, path + other + "&mine=1")).json().total).toBe(0);
      }
      expect((await get(signed, "/api/account")).json()).toMatchObject({
        cityBattleMs: null, snowBattleMs: null, cityBestMs: null,
        circuitBattleBests: [{ key: "monaco", name: "Монако", ms }],
      });
      const share = await post(signed, "/api/race/" + id + "/challenge");
      const { token, url } = share.json();
      const short = new URL(url).pathname;
      const landing = await get("", short);
      expect(landing.body).toContain("/race/?battle=1&amp;circuit=monaco&amp;challenge=" + token);
      expect(landing.body).toContain("Монако · Бой · 1 круг");
      expect((await get("", short + "/card")).json()).toMatchObject({
        city: true, battle: true, gp: { track: "monaco", course: "Монако", distance: "Бой · 1 круг" }, vehicle, ms,
      });
      expect((await get("", "/api/race/challenges/" + token)).json()).toMatchObject({ version, ms, vehicle });
    });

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
