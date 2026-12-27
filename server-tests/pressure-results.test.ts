import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Pool } from "pg";
import { buildApp } from "../server/app";

const db = process.env.TEST_DATABASE_URL;
(db ? describe : describe.skip)("Private pressure replay report", () => {
  let admin: Pool, pool: Pool, app: Awaited<ReturnType<typeof buildApp>>;
  const origin = "https://pressure.test",
    report = "/api/pressure/report";
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const guest = "playne_guest=" + "b".repeat(43),
    owner = "playne_session=" + "o".repeat(43);
  const player = "playne_session=" + "p".repeat(43),
    signed = guest + "; " + player;
  const ids: string[] = [];
  const get = (url: string, cookie = "") =>
    app.inject({ url, headers: { cookie } });
  const post = (
    id: string,
    cookie: string,
    step: string,
    nextId?: string,
    viewport = "compact",
  ) =>
    app.inject({
      method: "POST",
      url: `/api/games/${id}/pressure-result`,
      headers: { cookie, origin },
      payload: { step, nextId, viewport },
    });
  beforeAll(async () => {
    if (!db || new URL(db).pathname !== "/playne_test")
      throw new Error("Isolated test database required");
    admin = new Pool({ connectionString: db });
    await admin.query("CREATE SCHEMA playne_pressure_test");
    pool = new Pool({
      connectionString: db,
      options: "-c search_path=playne_pressure_test",
    });
    await pool.query(readFileSync("server/schema.sql", "utf8"));
    for (const token of ["o", "p"]) {
      const id = (
        await pool.query(
          "insert into playne_users(nickname) values($1) returning id",
          ["Test " + token],
        )
      ).rows[0].id;
      ids.push(id);
      await pool.query(
        "insert into playne_auth_sessions(token_hash,user_id,expires_at) values($1,$2,now()+interval '1 day')",
        [hash(token.repeat(43)), id],
      );
    }
    app = await buildApp(pool, {
      origin,
      redirect: origin + "/api/auth/yandex/callback",
      googleKey: "test",
      yandexId: "client",
      yandexSecret: "test",
      secure: true,
      revision: "test",
      email: { origin, adminId: ids[0], secret: "" },
    });
  });
  beforeEach(async () => {
    await pool.query("TRUNCATE playne_games CASCADE");
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await admin?.query("DROP SCHEMA IF EXISTS playne_pressure_test CASCADE");
    await admin?.end();
  });
  async function game(
    options: {
      account?: string;
      comparison?: boolean;
      browser?: string;
      game?: string;
      points?: number;
      trial?: boolean;
      pending?: boolean;
    } = {},
  ) {
    const row = (
      await pool.query(
        `INSERT INTO playne_games(game,browser_hash,owner_id,challenge,completed_at,score_units,published_at,answers)
      VALUES($1,$2,$3,$4,CASE WHEN NOT $5 THEN now() END,$6,
      CASE WHEN NOT $5 AND $3::uuid IS NOT NULL THEN now() END,$7) RETURNING id,browser_hash`,
        [
          options.game ?? "pressure",
          hash((options.browser ?? "b").repeat(43)),
          options.account ?? null,
          { comparison: options.comparison ?? false },
          !!options.pending,
          options.pending ? null : (options.points ?? 0) * 10,
          JSON.stringify([{ reason: "Здесь нажимать не нужно." }]),
        ],
      )
    ).rows[0];
    if (options.trial)
      await pool.query(
        "INSERT INTO playne_guest_trials(game,browser_hash,run_id) VALUES('pressure',$1,$2)",
        [row.browser_hash, row.id],
      );
    return row.id as string;
  }
  it("only exposes aggregates to the owner and excludes their own games", async () => {
    expect((await get(report)).statusCode).toBe(401);
    expect((await get(report, player)).statusCode).toBe(403);
    expect((await get("/api/account", player)).json()).not.toHaveProperty(
      "pressureReportAvailable",
    );
    expect(
      (await get("/api/account", owner)).json().pressureReportAvailable,
    ).toBe(true);
    for (const search of ["?days=30", "?viewport=any", "?days=1&days=7"])
      expect((await get(report + search, owner)).statusCode).toBe(400);
    const id = await game({ account: ids[0] });
    expect((await post(id, guest + "; " + owner, "view")).statusCode).toBe(204);
    const data = await get(report, owner);
    expect(data.statusCode, data.body).toBe(200);
    expect(data.headers["cache-control"]).toBe("no-store");
    expect(data.json()).toEqual({ groups: [], outcomes: [] });
  });
  it("requires a real, finished, non-comparison game in this browser", async () => {
    const id = await game({ trial: true });
    for (const key of [
      await game({ account: ids[1], pending: true }),
      await game({ account: ids[1], game: "circle" }),
      await game({ account: ids[1], comparison: true }),
      await game({ account: ids[0] }),
      await game({ account: ids[1], browser: "x" }),
    ])
      expect((await post(key, signed, "view")).statusCode).toBe(404);
    expect((await post(id, player, "click")).statusCode).toBe(404);
    expect((await post(id, signed, "login")).statusCode).toBe(404);
    expect((await post(id, guest, "view", undefined, "ultra")).statusCode).toBe(
      400,
    );
    expect((await post(id, guest, "start", "oops")).statusCode).toBe(400);
    expect((await post(id, guest, "spoofed")).statusCode).toBe(400);
    expect((await post(id, guest, "view", id)).statusCode).toBe(400);
    expect((await post("invalid", guest, "view")).statusCode).toBe(400);
    expect((await get(report, owner)).json().groups).toEqual([]);
  });
  it("shows the pre-release baseline before the first exposure, including repeats across midnight", async () => {
    const id = await game({ trial: true });
    const next = await game({ account: ids[1], points: 1 });
    await pool.query(
      "UPDATE playne_games SET created_at='2026-12-26 23:56+03',completed_at='2026-12-26 23:58+03',owner_id=$2,published_at='2026-12-27 00:01+03' WHERE id=$1",
      [id, ids[1]],
    );
    await pool.query(
      "UPDATE playne_games SET created_at='2026-12-27 00:02+03',completed_at='2026-12-27 00:05+03' WHERE id=$1",
      [next],
    );
    const { outcomes, groups } = (await get(report, owner)).json();
    expect(groups).toEqual([]);
    expect(outcomes).toEqual([
      { baseline: true, zero: true, total: 1, saved: 1, replayed: 1 },
    ]);
  });
  it("merges out-of-order signals and compares server scores within 30 minutes", async () => {
    const id = await game({ trial: true });
    for (const step of ["click", "view", "view", "click"])
      expect((await post(id, guest, step)).statusCode).toBe(204);
    await pool.query(
      "UPDATE playne_games SET owner_id=$1,published_at=now() WHERE id=$2",
      [ids[1], id],
    );
    expect((await post(id, guest, "login")).statusCode).toBe(404);
    expect((await post(id, signed, "login")).statusCode).toBe(204);
    for (const n of [
      id,
      await game({ account: ids[1], browser: "z" }),
      await game({ account: ids[1], comparison: true }),
      await game({ account: ids[0] }),
      await game({ account: ids[1], game: "circle" }),
    ])
      expect((await post(id, signed, "start", n)).statusCode).toBe(404);
    const next = await game({ account: ids[1], pending: true });
    expect((await post(id, signed, "start", next)).statusCode).toBe(204);
    expect(
      (
        await post(
          id,
          signed,
          "start",
          await game({ account: ids[1], pending: true }),
        )
      ).statusCode,
    ).toBe(204);
    const fresh = await get(report, owner);
    expect(fresh.json().groups).toEqual([
      {
        guest: true,
        zero: true,
        mistake: "wait",
        mature: false,
        views: 1,
        clicks: 1,
        confirmed: 1,
        starts: 1,
        completed: 0,
        improved: 0,
      },
    ]);
    expect(fresh.json().outcomes).toEqual([]);
    expect(fresh.body).not.toContain(id);
    expect((await get(report + "?viewport=wide", owner)).json()).toEqual({
      groups: [],
    });
    await pool.query("DELETE FROM playne_games WHERE id<>$1 AND id<>$2", [
      id,
      next,
    ]);
    await pool.query(
      "UPDATE playne_games SET completed_at=now(),score_units=20 WHERE id=$1",
      [next],
    );
    await pool.query(`UPDATE playne_games SET completed_at=completed_at-interval '31 minutes',
      created_at=created_at-interval '31 minutes',published_at=published_at-interval '31 minutes'`);
    const data = (await get(report, owner)).json();
    expect(data.groups[0]).toMatchObject({
      mature: true,
      completed: 1,
      improved: 1,
    });
    expect(data.outcomes).toEqual([
      { baseline: false, zero: true, total: 1, saved: 1, replayed: 1 },
    ]);
    expect((await post(id, signed, "view")).statusCode).toBe(404);
    await pool.query("UPDATE playne_games SET completed_at=now() WHERE id=$1", [
      next,
    ]);
    const expired = (await get(report, owner)).json();
    expect(expired.groups[0]).toMatchObject({ completed: 0, improved: 0 });
    expect(expired.outcomes[0].replayed).toBe(0);
  });
  it("keeps ordinary account replays separate from guest authorization", async () => {
    const id = await game({ account: ids[1], points: 5 });
    expect((await post(id, signed, "login")).statusCode).toBe(404);
    const next = await game({ account: ids[1], points: 5 });
    expect((await post(id, signed, "start", next, "wide")).statusCode).toBe(
      204,
    );
    const data = (await get(report + "?days=28&viewport=wide", owner)).json();
    expect(data.groups[0]).toMatchObject({
      guest: false,
      zero: false,
      completed: 1,
      improved: 0,
      confirmed: 0,
    });
    await pool.query("DELETE FROM playne_users WHERE id=$1", [ids[1]]);
    expect((await get(report, owner)).json().groups).toEqual([]);
  });
});
