import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Pool } from "pg";
import { buildApp } from "../server/app";

const db = process.env.TEST_DATABASE_URL;
(db ? describe : describe.skip)("OAuth lifecycle in PostgreSQL", () => {
  let admin: Pool, pool: Pool, app: Awaited<ReturnType<typeof buildApp>>;
  const origin = "https://login.test",
    report = "/api/auth/report",
    path = "/geo/?mode=daily";
  const owner = "playne_session=" + "x".repeat(43);
  const get = (url: string, cookie = "") =>
    app.inject({ url, headers: { cookie } });
  let mode = "",
    reads = 0;
  beforeAll(async () => {
    if (!db || new URL(db).pathname !== "/playne_test")
      throw new Error("Isolated test database required");
    admin = new Pool({ connectionString: db });
    await admin.query("CREATE SCHEMA playne_login_test");
    pool = new Pool({
      connectionString: db,
      options: "-c search_path=playne_login_test",
    });
    await pool.query(readFileSync("server/schema.sql", "utf8"));
    const { rows } = await pool.query(
      "insert into playne_users(nickname) values('owner') returning id",
    );
    await pool.query(
      "INSERT INTO playne_auth_sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '1 day')",
      [createHash("sha256").update("x".repeat(43)).digest("hex"), rows[0].id],
    );
    app = await buildApp(
      pool,
      {
        origin,
        redirect: origin + "/api/auth/yandex/callback",
        googleKey: "test",
        yandexId: "client",
        yandexSecret: "test",
        secure: true,
        revision: "test",
        email: { origin, adminId: rows[0].id, secret: "" },
      },
      async (url) => {
        if (String(url).includes("/token")) {
          if (mode === "timeout")
            throw new DOMException("timeout", "TimeoutError");
          if (mode === "refused") return new Response(null, { status: 400 });
          return Response.json({ access_token: "test-private" });
        }
        reads++;
        if (mode === "unavailable" || (mode === "retry" && reads === 1))
          return new Response(null, { status: 503 });
        return Response.json({
          id: "test-player",
          client_id: mode === "wrong" ? "other" : "client",
        });
      },
    );
  });
  beforeEach(async () => {
    mode = "";
    reads = 0;
    await pool.query("TRUNCATE playne_login_attempts,playne_login_unmatched");
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await admin?.query("DROP SCHEMA IF EXISTS playne_login_test CASCADE");
    await admin?.end();
  });
  async function start(target = path) {
    const res = await get(
      "/api/auth/yandex/start?surface=game_result&viewport=compact&return=" +
        encodeURIComponent(target),
    );
    const query = new URL(res.headers.location!).searchParams;
    expect(query.get("scope")).toContain("login:email");
    const cookie =
      "playne_guest=" +
      res.cookies.find((c) => c.name === "playne_guest")!.value;
    return (args: string, jar = cookie) =>
      get(
        "/api/auth/yandex/callback?state=" + query.get("state") + "&" + args,
        jar,
      );
  }
  const stats = async () => (await get(report, owner)).json();
  it.each([
    ["cancel", "error=access_denied", "cancelled", "cancelled"],
    ["provider", "error=server_error", "failed", "provider"],
    ["no_code", "code=", "failed", "missing_code"],
    ["timeout", "code=test", "failed", "token_timeout"],
    ["refused", "code=test", "failed", "token_refused"],
    ["wrong", "code=test", "failed", "profile"],
    ["unavailable", "code=test", "failed", "profile_unavailable"],
  ])(
    "returns to the same mode after %s",
    async (kind, query, status, issue) => {
      mode = kind;
      const finish = await start();
      const response = await finish(query);
      expect(response.headers.location).toBe(path + "&auth=" + status);
      expect(response.cookies.some((c) => c.name === "playne_session")).toBe(
        false,
      );
      expect((await stats()).groups).toMatchObject([
        {
          game: "geo",
          surface: "game_result",
          starts: 1,
          returns: 1,
          issue,
          signed: 0,
        },
      ]);
    },
  );
  it("counts pending then absent and never authenticates an expired attempt", async () => {
    const finish = await start();
    expect((await stats()).groups[0].absent).toBe(0);
    await pool.query(
      "UPDATE playne_login_attempts SET created_at=now()-interval '11 minutes'",
    );
    expect((await stats()).groups[0].absent).toBe(1);
    await pool.query(
      "UPDATE playne_oauth_states SET expires_at=now()-interval '1 minute'",
    );
    expect((await finish("code=test")).headers.location).toBe(
      path + "&auth=expired",
    );
    expect((await stats()).groups[0]).toMatchObject({
      absent: 0,
      issue: "expired",
      signed: 0,
    });
  });
  it("does not consume another browser's state, retries profile once and protects diagnostics", async () => {
    mode = "retry";
    const finish = await start(
      "/geo/?saved=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    );
    await finish("code=test", "");
    const ok = await finish("code=test");
    expect(reads).toBe(2);
    const cookie =
      "playne_session=" +
      ok.cookies.find((c) => c.name === "playne_session")!.value;
    expect((await get(report)).statusCode).toBe(401);
    expect((await get(report, cookie)).statusCode).toBe(403);
    expect(
      (await get("/api/account", cookie)).json().loginReportAvailable,
    ).toBeUndefined();
    expect((await get(report + "?days=99", owner)).statusCode).toBe(400);
    expect((await get(report + "?viewport=wide", owner)).json().groups).toEqual(
      [],
    );
    expect((await stats()).unmatched).toEqual([
      { reason: "browser_changed", n: 1 },
    ]);
    expect((await stats()).groups[0]).toMatchObject({
      starts: 1,
      returns: 1,
      signed: 1,
      confirmed: 0,
      missing: 1,
      published: 0,
    });
    const confirm = () =>
      app.inject({
        url: "/api/me",
        headers: { cookie, "x-playne-login": "return" },
      });
    const pair = await Promise.all([confirm(), confirm()]);
    expect(pair.filter((r) => !!r.json().loginReceipt)).toHaveLength(1);
    expect((await stats()).groups[0].confirmed).toBe(1);
    expect(JSON.stringify(await stats())).not.toMatch(
      /test-player|aaaaaaa|test-private|session|code=test/,
    );
  });
});
