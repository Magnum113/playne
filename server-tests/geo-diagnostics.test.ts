import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Pool } from "pg";
import { buildApp } from "../server/app";
import { GEO_SCORE_VERSION } from "../src/geo";

const db = process.env.TEST_DATABASE_URL;
(db ? describe : describe.skip)("private geo diagnostics in PostgreSQL", () => {
  let admin: Pool;
  let pool: Pool;
  let app: Awaited<ReturnType<typeof buildApp>>;
  const origin = "https://geo.test";
  const report = "/api/geo/report";
  const tokens = ["o".repeat(43), "p".repeat(43)];
  const [owner, other] = tokens.map(t => "playne_session=" + t);
  const get = (url: string, cookie = "") => app.inject({ url, headers: { cookie } });
  const post = (url: string, cookie: string, payload: object) =>
    app.inject({ method: "POST", url, headers: { cookie, origin }, payload });
  const start = async (session = "", mode = "classic") => {
    const me = await get("/api/me", session);
    const cookie = [session, ...me.cookies.map(c => `${c.name}=${c.value}`)].filter(Boolean).join("; ");
    const res = await post("/api/games", cookie, { game: "geo", mode, geoRulesVersion: GEO_SCORE_VERSION });
    expect(res.statusCode, res.body).toBe(200);
    const run = res.json();
    const prefix = `/api/games/${run.id}`;
    return { cookie, run, prefix, path: prefix + "/geo-steps" };
  };
  const row = { viewport: "compact", round: 1, elapsed: 750, steps: ["sdk","search"], stage: "search", flags: [] };
  beforeAll(async () => {
    if (!db || new URL(db).pathname !== "/playne_test") throw new Error("Isolated test database required");
    admin = new Pool({ connectionString: db });
    await admin.query("CREATE SCHEMA playne_geo_diagnostics_test");
    pool = new Pool({ connectionString: db, options: "-c search_path=playne_geo_diagnostics_test" });
    await pool.query(readFileSync("server/schema.sql", "utf8"));
    const ids = [];
    for (const token of tokens) {
      const { rows } = await pool.query("INSERT INTO playne_users(nickname) VALUES ($1) RETURNING id", ["Test " + token[0]]);
      ids.push(rows[0].id);
      await pool.query("INSERT INTO playne_auth_sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '1 day')",
        [createHash("sha256").update(token).digest("hex"), rows[0].id]);
    }
    app = await buildApp(pool, {
      origin, redirect: origin + "/api/auth/yandex/callback", googleKey: "test",
      yandexId: "test", yandexSecret: "test", secure: true, revision: "geo-test",
      email: { origin, adminId: ids[0], secret: "" },
    }, async url => {
      const [lat, lng] = new URL(String(url)).searchParams.get("pano")!.split(",").map(Number);
      return Response.json({ status: "OK", location: { lat, lng } });
    });
  });
  beforeEach(async () => { await pool.query("DELETE FROM playne_geo_steps"); });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await admin?.query("DROP SCHEMA IF EXISTS playne_geo_diagnostics_test CASCADE");
    await admin?.end();
  });

  it("only lets the configured owner see the report and excludes owner test games", async () => {
    expect((await get(report)).statusCode).toBe(401);
    expect((await get(report, other)).statusCode).toBe(403);
    expect((await get("/api/account", other)).json()).not.toHaveProperty("geoReportAvailable");
    expect((await get("/api/account", owner)).json().geoReportAvailable).toBe(true);
    const { cookie, path } = await start(owner);
    expect((await post(path, cookie, row)).statusCode).toBe(204);
    const data = await get(report, owner);
    expect(data.statusCode).toBe(200);
    expect(data.headers["cache-control"]).toBe("no-store");
    expect(data.json().rounds).toBeNull();
    expect((await get(report + "?days=999", owner)).statusCode).toBe(400);
  });

  it("rejects foreign games, future rounds and unbounded diagnostic data", async () => {
    const { cookie, path } = await start();
    expect((await post(path, other, row)).statusCode).toBe(404);
    expect((await post(path, cookie, { ...row, round: 2 })).statusCode).toBe(409);
    for (const invalid of [{ stage: "anything" }, { flags: ["unknown"] }, { reason: "raw", problem: "map" },
      { steps: ["__proto__"] }, { load: 9999 }, { elapsed: -2 }, { round: 1.5 }]) {
      expect((await post(path, cookie, { ...row, ...invalid })).statusCode).toBe(400);
    }
    expect((await get(report, owner)).json().rounds).toBeNull();
  });

  it("merges delayed beacons once, filters by layout and accounts for a return after 30 minutes", async () => {
    const { cookie, run, path } = await start();
    const failure = { ...row, reason: "search_timeout", problem: "search", flags: ["failed","exit","confirmed"] };
    await post(path, cookie, failure);
    await post(path, cookie, failure);
    expect((await get(report, owner)).json().stops).toBeNull();
    await pool.query("UPDATE playne_geo_steps SET updated_at=now()-interval '31 minutes'");
    const stalled = (await get(report + "?player=guest&viewport=compact&days=1&mode=classic", owner)).json();
    expect(stalled.rounds[0]).toMatchObject({ starts: 1, ready: 0, failed: 1, lost: 1, answers: 0 });
    expect(stalled.stops).toEqual([{ stage: "search", n: 1, exits: 1, error: 1, offline: 0 }]);
    expect((await get(report + "?viewport=wide", owner)).json().rounds).toBeNull();
    expect((await get(report + "?player=account", owner)).json().rounds).toBeNull();
    await post(path, cookie, { ...row, steps: ["ready","map","pin"], stage: "pin", load: 1080, elapsed: 1300,
      flags: ["manual","recovered"] });
    await post(path, cookie, row);
    const resumed = await get(report, owner);
    expect(resumed.json().rounds[0]).toMatchObject({ starts: 1, ready: 1, pin: 1, recovered: 1, lost: 0, median: 1080 });
    expect(resumed.json().stops).toBeNull();
    expect(resumed.body).not.toContain(run.id);
    expect(resumed.body).not.toContain("Test ");
  });

  it("recognizes an actual server answer even if the final snapshot was lost, and detects continuation", async () => {
    const { cookie, run, prefix, path } = await start();
    const place = run.challenge.places[0];
    const point = place.view ?? place;
    const verified = await post(prefix + "/panorama", cookie, { index: 0, pano: `${point.lat},${point.lng}` });
    expect(verified.statusCode).toBe(200);
    await post(path, cookie, { ...row, stage: "submit", steps: ["ready","map","pin","submit"] });
    const answer = await post(prefix + "/answers", cookie, { index: 0, answer: { guess: { lat: 10, lng: 20 } } });
    expect(answer.statusCode, answer.body).toBe(200);
    await pool.query("UPDATE playne_geo_steps SET updated_at=now()-interval '31 minutes'");
    const first = (await get(report, owner)).json();
    expect(first.rounds[0]).toMatchObject({ answers: 1, lost: 0 });
    expect(first.stops[0].stage).toBe("result");
    expect((await post(path, cookie, { ...row, round: 2 })).statusCode).toBe(204);
    expect((await get(report, owner)).json().stops).toBeNull();
  });

  it("counts a long successful load once and excludes background tabs and invalid timings", async () => {
    const { cookie, path } = await start();
    const ready = { ...row, stage: "ready", steps: ["search", "paint", "ready"], elapsed: 9000,
      load: 8600, longestStage: "paint", longestMs: 7200 };
    expect((await post(path, cookie, { ...ready, longestMs: 8800 })).statusCode).toBe(400);
    expect((await post(path, cookie, ready)).statusCode).toBe(204);
    await post(path, cookie, row);
    expect((await get(report, owner)).json().delays).toEqual([{ stage: "paint", n: 1, median: 7200, lost: 0 }]);
    await post(path, cookie, { ...ready, flags: ["hidden"] });
    expect((await get(report, owner)).json().delays).toBeNull();
  });

  it("keeps the same replacement and attributes missing coverage to the original place", async () => {
    const { cookie, run, path, prefix } = await start();
    const from = run.challenge.places[0].id;
    const first = await post(prefix + "/replace", cookie, { index: 0, from });
    expect(first.statusCode, first.body).toBe(200);
    const second = await post(prefix + "/replace", cookie, { index: 0, from });
    expect(second.json().place.id).toBe(first.json().place.id);
    expect(first.json().place.id).not.toBe(from);
    await post(path, cookie, { ...row, place: from, problem: "search", reason: "no_coverage", flags: ["replacement"] });
    const result = await pool.query("SELECT location_key FROM playne_geo_steps WHERE run_id=$1", [run.id]);
    expect(result.rows[0].location_key).toBe(from);
  });
});
