import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { buildApp } from "../server/app";
import { safeReturn } from "../server/scoring";
import { VERSION, ghostTrack } from "../rally/src/replay.js";

const database = process.env.TEST_DATABASE_URL;
const recording = "B".repeat(6581);
const slower = "A".repeat(1200) + "B".repeat(6137);

it("ограничивает адрес возврата на трассу после входа", () => {
  expect(safeReturn("/race")).toBe("/race/");
  expect(safeReturn("/race/")).toBe("/race/");
  expect(safeReturn("/race/?view=history")).toBe("/race/?view=history");
  const ghost = "/race/?ghost=aa553623-ba09-4308-87ee-dae849194fa2";
  expect(safeReturn(ghost)).toBe(ghost);
  expect(safeReturn(ghost + "&view=history")).toBe("/account/");
  expect(safeReturn("/race/?view=//example.org")).toBe("/account/");
  expect(safeReturn("/race/?ghost=abc")).toBe("/account/");
  expect(safeReturn("/race/?return=//example.org")).toBe("/account/");
  expect(safeReturn("/race/?claim=abc")).toBe("/account/");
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
    const login = async (browser: string, name: string, claim?: string) => {
      const target = "/race/" + (claim ? "?claim=" + claim : "");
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
        target + (claim ? "&" : "?") + "auth=success",
      );
      return cookie(result);
    };
    async function start(browser: string, age = true) {
      const res = await post(browser, "/api/race/start");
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

    beforeAll(async () => {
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
    afterAll(async () => {
      await app?.close();
      await pool?.end();
      await admin?.query("DROP SCHEMA " + schema + " CASCADE");
      await admin?.end();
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
  },
);
