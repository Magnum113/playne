import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { buildApp } from "../server/app";
import { entryLogin, entrySeen, registerFinish } from "../server/retention";
import { maintainRetention } from "../server/retention-report";
import { geoDailyDate } from "../src/geoDaily";
import { GEO_SCORE_VERSION } from "../src/geo";
import { type RetentionData } from "../src/retentionData";

const db = process.env.TEST_DATABASE_URL;
(db ? describe : describe.skip)("Playne first touch and return test", () => {
  let main: Pool, pool: Pool, app: Awaited<ReturnType<typeof buildApp>>;
  const origin = "https://retention.test";
  const hash = (s: string) => createHash("sha256").update(s.repeat(43)).digest("hex");
  const guest = (s: string) => "playne_guest=" + s.repeat(43);
  const auth = (s: string) => "playne_session=" + s.repeat(43);
  const report = "/api/retention/report";
  let owner: string, player: string;
  const get = (url: string, cookie = "", entry?: string) =>
    app.inject({ url, headers: { cookie, ...(entry ? { "x-playne-entry": entry } : {}) } });
  const read = async (query = "") => {
    const r = await get(report + query, auth("a"));
    expect(r.statusCode, r.body).toBe(200);
    return r.json() as RetentionData;
  };
  const path = (id: string) => "/api/games/" + id + "/route-offer";
  const post = (id: string, s: string, step: string) =>
    app.inject({ method: "POST", url: path(id), headers: { cookie: guest(s), origin }, payload: { step } });
  // Explicit times independent of the test machine's time zone.
  const finish = async (
    s: string,
    options: {
      game?: string;
      mode?: string;
      at?: string;
      owner?: string;
      comparison?: boolean;
      day?: string;
    } = {},
  ) => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const id = randomUUID();
      await c.query(
        `INSERT INTO playne_games(id,browser_hash,owner_id,game,mode,challenge,completed_at,created_at)
        VALUES($1,$2,$3,$4,$5,$6,${options.at || "now()"},${options.at || "now()"})`,
        [
          id,
          hash(s),
          options.owner ?? null,
          options.game ?? "naglaz",
          options.mode ?? "classic",
          { comparison: !!options.comparison, day: options.day ?? geoDailyDate() },
        ],
      );
      await registerFinish(c, id, owner);
      await c.query("COMMIT");
      return id;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  };
  beforeAll(async () => {
    if (!db || new URL(db).pathname !== "/playne_test") throw Error("Isolated test DB only");
    main = new Pool({ connectionString: db });
    await main.query("CREATE SCHEMA playne_retention_test");
    pool = new Pool({ connectionString: db, options: "-c search_path=playne_retention_test" });
    const schema = readFileSync("server/schema.sql", "utf8");
    await pool.query(schema);
    await pool.query(schema);
    for (const s of ["a", "b"]) {
      const id = (
        await pool.query("INSERT INTO playne_users(nickname) VALUES($1) RETURNING id", ["Test " + s])
      ).rows[0].id;
      if (s === "a") owner = id;
      else player = id;
      await pool.query(
        "INSERT INTO playne_auth_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
        [hash(s), id],
      );
    }
    app = await buildApp(pool, {
      origin,
      redirect: origin + "/api/auth/yandex/callback",
      secure: true,
      yandexId: "test",
      yandexSecret: "test",
      revision: "test",
      email: { adminId: owner, origin, secret: "" },
    });
  });
  beforeEach(async () => {
    await pool.query(
      "DELETE FROM playne_race_home;DELETE FROM playne_grid_home;DELETE FROM playne_games;DELETE FROM playne_entries;DELETE FROM playne_race_runs;UPDATE playne_route_plan SET started_at=now()-interval '30 days',closed_at=NULL,final_report=NULL;",
    );
  });
  afterAll(async () => {
    await app?.close();
    await pool?.end();
    await main?.query("DROP SCHEMA IF EXISTS playne_retention_test CASCADE");
    await main?.end();
  });

  const gridPost = (cookie: string, url: string, payload: Record<string, unknown>) =>
    app.inject({ method: "POST", url, headers: { origin, cookie }, payload });
  const clickGrid = (cookie: string, id: string, viewport = "compact") =>
    gridPost(cookie, "/api/retention/grid-home", { id, viewport });
  const enterGrid = (cookie: string, id: string, viewport = "compact") =>
    app.inject({ url: "/api/me", headers: { cookie, "x-playne-grid-home": id + "." + viewport } });
  const newGrid = async (cookie: string) => {
    const run = await gridPost(cookie, "/api/games", { game: "colorfle", mode: "grid" });
    expect(run.statusCode, run.body).toBe(200);
    return "/api/games/" + run.json().id;
  };

  const raceClick = (cookie: string, id: string, viewport = "compact") =>
    gridPost(cookie, "/api/retention/race-home", { id, viewport });
  const raceOpen = (cookie: string, id: string, viewport = "compact") =>
    app.inject({
      url: "/api/race/leaderboard?version=8",
      headers: { cookie, "x-playne-race-home": id + "." + viewport },
    });
  const raceAttempt = async (cookie: string, id?: string, version = 8, claimed = true) => {
    const res = await gridPost(cookie, "/api/race/start", {
      homeVisit: id, version, grid: true, vehicle: version === 7 ? 5 : 1,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(!!res.json().home).toBe(claimed);
    return res.json().id as string;
  };
  const progress = (cookie: string, id: string, step: string, run?: string) =>
    gridPost(cookie, "/api/retention/race-progress", { id, step, run });
  const makeOlder = (id: string) =>
    pool.query("UPDATE playne_race_runs SET started_at=now()-interval '6 minutes' WHERE id=$1", [id]);

  it("counts unique race card visitors, a loaded menu, a green light and a finish independently", async () => {
    const ids = Array.from({ length: 5 }, () => randomUUID());
    const cookies = ["j", "k", "l", "m", "n"].map(guest);
    for (const [i, cookie] of cookies.entries()) {
      const viewport = i < 2 ? "compact" : "wide";
      await get("/api/me", cookie, (i < 2 ? "direct" : "search") + ".home." + viewport);
      // A landing can arrive before a keepalive, or without it.
      if (i) expect((await raceOpen(cookie, ids[i], viewport)).statusCode).toBe(200);
      if (i < 4) expect((await raceClick(cookie, ids[i], viewport)).statusCode).toBe(204);
      if (i >= 2) await progress(cookie, ids[i], "ready");
    }
    const reserved = await raceAttempt(cookies[2], ids[2]);
    // Exiting during the countdown does not count as a start.
    expect((await read()).raceHome).toMatchObject({ clicks: 5, opens: 4, ready: 3, starts: 0 });
    const city = await raceAttempt(cookies[3], ids[3]);
    const snow = await raceAttempt(cookies[4], ids[4], 7);
    await progress(cookies[3], ids[3], "start", city);
    await progress(cookies[3], ids[3], "start", city);
    await progress(cookies[4], ids[4], "start", snow);
    await makeOlder(snow);
    await progress(cookies[4], ids[4], "finish", snow);
    await progress(cookies[4], ids[4], "finish", snow);
    const expected = {
      clicks: 5, opens: 4, ready: 3, starts: 2, finishes: 1, verified: 0,
      cityStarts: 1, cityFinishes: 0, snowStarts: 1, snowFinishes: 1,
    };
    expect((await read()).raceHome).toEqual(expected);
    expect((await read("?channel=search&viewport=wide")).raceHome).toMatchObject({ clicks: 3, starts: 2, finishes: 1 });
    expect((await read("?viewport=compact")).raceHome).toMatchObject({ clicks: 2, opens: 1, starts: 0 });
    // Physical crossing counts even if a replay was too long for ranking.
    expect((await pool.query("SELECT completed_at FROM playne_race_runs WHERE id=$1", [snow])).rows[0].completed_at).toBeNull();
    await pool.query("DELETE FROM playne_race_runs WHERE id=ANY($1::uuid[])", [[city, snow, reserved]]);
    expect((await read()).raceHome).toEqual(expected);
    await pool.query("UPDATE playne_race_home SET clicked_at=now()-interval '10 days'");
    expect((await read("?days=7")).raceHome.clicks).toBe(0);
    expect((await read("?days=28")).raceHome).toEqual(expected);
    await pool.query("UPDATE playne_race_home SET clicked_at=now()-interval '181 days'");
    await maintainRetention(pool, owner);
    expect((await pool.query("SELECT * FROM playne_race_home_runs")).rowCount).toBe(0);
  });

  it("merges restarts, track changes, account devices and a server-confirmed replay after dropped events", async () => {
    const cookie = guest("r"), id = randomUUID();
    await raceOpen(cookie, id);
    const aborted = await raceAttempt(cookie, id);
    await progress(cookie, id, "start", aborted);
    const signed = cookie + "; " + auth("b");
    await raceOpen(signed, id);
    const retry = await raceAttempt(signed, id);
    await makeOlder(retry);
    await progress(signed, id, "finish", retry);
    const other = guest("z") + "; " + auth("b");
    const id2 = randomUUID();
    await raceOpen(other, id2);
    // This signed run uses the solo recording fixture, without leaderboard rivals.
    const solo = await gridPost(other, "/api/race/start", { version: 7, vehicle: 5, homeVisit: id2 });
    expect(solo.json().home).toBe(true);
    const snow = solo.json().id;
    await makeOlder(snow);
    const record = readFileSync("rally/test/input/snow-v5.txt", "utf8").replace(/\s/g, "");
    const res = await gridPost(other, "/api/race/" + snow + "/finish", { version: 7, recording: record });
    expect(res.statusCode, res.body).toBe(200);
    expect((await read()).raceHome).toEqual({
      clicks: 1, opens: 1, ready: 1, starts: 1, finishes: 1, verified: 1,
      cityStarts: 1, cityFinishes: 1, snowStarts: 1, snowFinishes: 1,
    });
  });

  it("rejects foreign, missing, expired and malformed attribution, ignores the owner and unrelated runs", async () => {
    const a = guest("c"), b = guest("d"), id = randomUUID(), id2 = randomUUID();
    const own = guest("f") + "; " + auth("a");
    await raceClick(own, randomUUID());
    await raceOpen(own, randomUUID());
    await raceOpen(a, id);
    await raceOpen(b, id);
    await raceAttempt(b, id, 8, false);
    await raceAttempt(a, undefined, 7, false);
    await raceAttempt(a, "not-valid", 7, false);
    const run = await raceAttempt(a, id);
    await makeOlder(run);
    await progress(b, id, "start", run);
    await progress(b, id, "finish", run);
    await progress(a, id2, "finish", run);
    const otherCookie = a + "; " + auth("b");
    await progress(otherCookie, id, "start", run);
    expect((await progress(a, id, "finish")).statusCode).toBe(400);
    expect((await progress(a, id, "verified", run)).statusCode).toBe(400);
    expect((await raceClick(a, "bad")).statusCode).toBe(400);
    await pool.query("UPDATE playne_race_home SET clicked_at=now()-interval '31 min',opened_at=now()-interval '31 min'");
    await raceOpen(a, id);
    await raceAttempt(a, id, 7, false);
    expect((await read()).raceHome).toMatchObject({ clicks: 1, opens: 1, ready: 1, starts: 0, finishes: 0 });
    expect((await get(report, guest("e"))).statusCode).toBe(401);
    expect((await get(report, auth("b"))).statusCode).toBe(403);
  });

  it("counts unique card users, first fields and five accepted answers in that same game", async () => {
    const ids = Array.from({ length: 4 }, () => randomUUID());
    for (const [i, s] of ["j", "k", "l", "m"].entries()) {
      const viewport = i < 2 ? "compact" : "wide";
      await get("/api/me", guest(s), (i < 2 ? "direct" : "search") + ".home." + viewport);
      // A late keepalive can arrive after the landing, or be dropped completely.
      if (i > 0) await enterGrid(guest(s), ids[i], viewport);
      if (i < 3) expect((await clickGrid(guest(s), ids[i], viewport)).statusCode).toBe(204);
    }
    await enterGrid(guest("k"), randomUUID());
    await enterGrid(guest("m"), ids[3]);
    const base = await newGrid(guest("m"));
    expect((await read()).gridHome).toEqual({ clicks: 4, opens: 3, starts: 0, finishes: 0 });
    const partial = await newGrid(guest("l"));
    await gridPost(guest("l"), partial + "/ready", { index: 0, gridHome: ids[2] });
    for (let index = 0; index < 5; index++) {
      const payload = { index, gridHome: index === 0 ? ids[3] : "resume" };
      const ready = await gridPost(guest("m"), base + "/ready", payload);
      expect(ready.json().homeStage).toBe(index === 0 ? "start" : "resume");
      if (!index) {
        expect((await gridPost(guest("m"), base + "/ready", payload)).json().homeStage).toBe("start");
        expect((await gridPost(guest("m"), base + "/ready", { index, gridHome: "resume" })).json().homeStage).toBe("resume");
      }
      const result = await gridPost(guest("m"), base + "/answers", { index, answer: { cell: 0 } });
      expect(result.statusCode, result.body).toBe(200);
      if (index === 3) expect((await read()).gridHome.finishes).toBe(0);
    }
    await finish("l", { game: "colorfle", mode: "grid" }); // Unrelated run from the same browser.
    expect((await read()).gridHome).toEqual({ clicks: 4, opens: 3, starts: 2, finishes: 1 });
    expect((await read("?channel=search&viewport=wide")).gridHome).toEqual({ clicks: 2, opens: 2, starts: 2, finishes: 1 });
    expect((await read("?viewport=compact")).gridHome).toEqual({ clicks: 2, opens: 1, starts: 0, finishes: 0 });
    await pool.query("DELETE FROM playne_games WHERE id=$1", [partial.split("/").pop()]);
    expect((await read()).gridHome.starts).toBe(2);
  });

  it("keeps a card through login, merges a signed player on two devices and excludes the owner", async () => {
    const id = randomUUID(), cookie = guest("n") + "; " + auth("b");
    await enterGrid(guest("n"), id);
    await enterGrid(cookie, id);
    const base = await newGrid(cookie);
    await gridPost(cookie, base + "/ready", { index: 0, gridHome: id });
    await enterGrid(guest("p") + "; " + auth("b"), randomUUID());
    await enterGrid(guest("q") + "; " + auth("a"), randomUUID());
    await clickGrid(guest("r") + "; " + auth("a"), randomUUID());
    const next = await newGrid(cookie);
    expect((await gridPost(cookie, next + "/ready", { index: 0, gridHome: id })).json()).not.toHaveProperty("homeStage");
    expect((await read()).gridHome).toEqual({ clicks: 1, opens: 1, starts: 1, finishes: 0 });
    expect((await pool.query("SELECT count(run_id)::int AS n FROM playne_grid_home")).rows[0].n).toBe(1);
    expect(JSON.stringify(await read())).not.toContain(id);
  });

  it("rejects foreign, late, unopened and reused visits and never assigns an older game", async () => {
    expect((await clickGrid(guest("z"), "wrong")).statusCode).toBe(400);
    expect((await clickGrid(guest("z"), randomUUID(), "mobile")).statusCode).toBe(400);
    await enterGrid(guest("z"), randomUUID() + ".wide");
    expect((await read()).gridHome.clicks).toBe(0);
    for (const [s, kind] of [["c", "foreign"], ["d", "late"], ["e", "click"], ["f", "old"]]) {
      const id = randomUUID();
      const cookie = guest(s);
      const base = kind === "old" ? await newGrid(cookie) : undefined;
      await clickGrid(kind === "foreign" ? guest("w") : cookie, id);
      if (kind !== "click") await enterGrid(cookie, id);
      if (kind === "late")
        await pool.query("UPDATE playne_grid_home SET clicked_at=now()-interval '31 minutes', opened_at=now()-interval '31 minutes' WHERE visit_id=$1", [id]);
      const run = base ?? await newGrid(cookie);
      const ready = await gridPost(cookie, run + "/ready", { index: 0, gridHome: id });
      expect(ready.statusCode).toBe(200);
      expect(ready.json()).not.toHaveProperty("homeStage");
    }
    expect((await read()).gridHome).toEqual({ clicks: 4, opens: 2, starts: 0, finishes: 0 });
    await pool.query("UPDATE playne_grid_home SET clicked_at=now()-interval '8 days'");
    expect((await read("?days=7")).gridHome.clicks).toBe(0);
    expect((await read("?days=28")).gridHome.clicks).toBe(4);
  });

  it("freezes the personalised card independently of route assignment, login and later results", async () => {
    const first = await finish("p");
    await pool.query("INSERT INTO playne_guest_trials(browser_hash,game,run_id) VALUES($1,'naglaz',$2)", [hash("p"), first]);
    expect((await get("/api/me", guest("p"))).json().completedGames).toEqual(["naglaz"]);
    expect((await get("/api/me", guest("q"))).json().completedGames).toEqual([]);
    const id = await finish("p", { game: "pressure" });
    await finish("p", { game: "colorfle" });
    await finish("q", { owner: player, game: "circle" });
    expect((await get("/api/me", auth("b"))).json().completedGames).toEqual(["circle"]);
    const other = await finish("q", { owner: player, game: "pressure" });
    const { rows } = await pool.query("SELECT run_id,suggestion FROM playne_route_test WHERE run_id=ANY($1)", [[id,other]]);
    expect(rows).toHaveLength(2);
    expect(rows).toContainEqual({ run_id: id, suggestion: "colorfle" });
    expect(rows).toContainEqual({ run_id: other, suggestion: "naglaz" });
  });

  it("uses only the first safe channel and page, including across login and return", async () => {
    expect((await get("/api/me", guest("x"), "search.naglaz.compact")).statusCode).toBe(200);
    await get("/api/me", guest("x"), "paid.colorfle.wide");
    await get("/api/me", guest("m"), "search.account.secret.full.url");
    await finish("x");
    await entryLogin(pool, hash("x"), false);
    await pool.query(
      "UPDATE playne_entries SET first_at=now()-interval '6 days', created_at=now()-interval '6 days'",
    );
    await finish("x", { game: "malokto", mode: "daily" });
    let r = await read();
    expect(r.entries.find((x) => x.dimension === "all")).toMatchObject({
      total: 1,
      new_visits: 1,
      finished: 1,
      signed: 1,
      mature: 0,
      returned: 0,
    });
    expect(r.entries.find((x) => x.dimension === "landing")?.key).toBe("naglaz");
    expect(r.entries.find((x) => x.dimension === "channel")?.key).toBe("search");
    expect(r.daily[0]).toMatchObject({ game: "malokto", starts: 1, finished: 1 });
    await pool.query(
      "UPDATE playne_entries SET first_at=now()-interval '8 days', returned_at=now()-interval '2 days', created_at=now()-interval '8 days'",
    );
    r = await read("?channel=search&viewport=compact&days=28");
    expect(r.entries[0]).toMatchObject({ mature: 1, returned: 1 });
    expect((await read("?channel=paid")).entries[0].total).toBe(0);
    expect((await read("?days=7")).entries[0].total).toBe(0);
  });

  it("isolates organic guide entries, matching finishes, follow-on games and grid outcomes", async () => {
    await entrySeen(pool,"search.guides.compact.google.colorfle",hash("x"));
    await entrySeen(pool,"search.malokto.wide.yandex",hash("y"));
    await entrySeen(pool,"paid.colorfle.compact",hash("z"));
    const id = await finish("x", {game:"colorfle",mode:"grid"});
    await pool.query("UPDATE playne_games SET answers=$1,score_units=3500 WHERE id=$2", [
      JSON.stringify([{score:80},{score:0,timedOut:true},{score:90},{score:90},{score:90}]), id]);
    await finish("x",{game:"circle",at:"now()+interval '1 minute'"});
    await finish("x",{game:"colorfle",mode:"grid",comparison:true});
    await finish("y",{game:"malokto",at:"now()+interval '25 hours'"});
    await finish("z",{game:"colorfle"});
    const report = await read("?channel=search&viewport=compact");
    expect(report.search).toEqual([{page:"guide_colorfle",engine:"google",visits:1,starts:1,finishes:1,follow:1,to_shade:0}]);
    expect(report.shade).toHaveLength(1);
    expect(report.shade[0]).toMatchObject({mode:"grid",starts:1,finishes:1,scores:350});
    expect(report.shade[0].stages[1]).toEqual({answers:1,expired:1,hits:0});
    expect((await read("?viewport=wide")).search).toEqual([{page:"malokto",engine:"yandex",visits:1,starts:0,finishes:0,follow:0,to_shade:0}]);
  });
  it("counts Size It Up to Shade only after the first size finish and within 24 hours", async () => {
    for(const s of ["a1","a2","a3","a4"]) {
      await entrySeen(pool,"search.naglaz.compact.yandex",hash(s));
      if (s==="a2") await finish(s,{game:"colorfle"});
      await finish(s,{game:"naglaz",at:"now()+interval '1 minute'"});
      if (s==="a2") continue;
      await finish(s,{game:s==="a3"?"circle":"colorfle",
        at:s==="a4"?"now()+interval '25 hours'":"now()+interval '3 minutes'"});
    }
    const report = await read();
    expect(report.search[0]).toMatchObject({visits:4,finishes:4,follow:2,to_shade:1});
    await pool.query(`INSERT INTO playne_race_runs(version,browser_hash,started_at,completed_at,elapsed_ms,place,peak_kmh,frames)
      VALUES(1,$1,now()+interval '3 minutes',now()+interval '4 minutes',60000,1,152,'a')`, [hash("a4")]);
    expect((await read()).search[0]).toMatchObject({visits:4,finishes:4,follow:3,to_shade:1});
  });
  it("counts unique links once across retries and excludes self plays and admin", async () => {
    await entrySeen(pool,"search.naglaz.compact.yandex",hash("p"));
    const source = await finish("p",{owner:player});
    const token="x".repeat(43);
    await pool.query(`INSERT INTO playne_challenges(token,run_id,browser_hash,created_by,share_v2_at,message_copy_at,native_share_at)
         VALUES($1,$2,$3,$4,now(),now(),now())`,[token,source,hash("p"),player]);
    for(const s of ["q","r","s","t"]) {
      const id = await finish(s,{owner:s==="q"?player:s==="r"?owner:undefined,comparison:true});
      await pool.query("UPDATE playne_games SET challenge=$1,completed_at=CASE WHEN $2 THEN NULL ELSE completed_at END WHERE id=$3",
        [{comparison:true,comparisonToken:token,...(s==="s"?{retryOf:source}:{})},s==="t",id]);
    }
    const stats = (await read()).invites;
    expect(stats).toEqual([{game:"naglaz",links:1,copied:1,messages:1,shared:1,started:1,finished:1,first_finishes:1,daily:0,resumed:0,comparable:1,mature:0,finished_week:0}]);
    const daily = await finish("d");
    await pool.query("INSERT INTO playne_daily_invites(run_id,source_run_id,issued_at,resumed) SELECT $1,run_id,created_at,true FROM playne_challenges", [daily]);
    const updated = await read("?channel=search");
    expect(updated.invites[0]).toMatchObject({started:1,finished:1,first_finishes:1,daily:1,resumed:1});
    await finish("returning", { game: "circle" });
    for (const browser of ["first", "second", "returning", "second"]) {
      const id = await finish(browser, { comparison: true });
      await pool.query("UPDATE playne_games SET challenge=$1 WHERE id=$2", [
        { comparison: true, comparisonToken: token }, id,
      ]);
    }
    expect((await read()).invites[0]).toMatchObject({started:1,finished:1,first_finishes:3});
    await pool.query(`INSERT INTO playne_race_runs(version,browser_hash,started_at,completed_at,elapsed_ms,place,peak_kmh,frames)
      VALUES(1,$1,now()-interval '2 minutes',now()-interval '1 minute',60000,2,130,'a')`, [hash("first")]);
    expect((await read()).invites[0]).toMatchObject({started:1,finished:1,first_finishes:2});
    expect(JSON.stringify(updated)).not.toContain(token);
    expect((await read("?viewport=wide")).invites).toHaveLength(0);
    await pool.query("UPDATE playne_challenges SET revoked_at=now()");
    expect((await read()).invites).toHaveLength(0);
  });
  it("matches the seven-day invitation baseline without mixing new games, late finishes or old URLs", async () => {
    for (const [i, name] of ["retry", "new", "late", "reused", "other", "unfinished"].entries()) {
      const game = name === "other" ? "malokto" : "naglaz";
      const source = await finish("source" + i, {game, at:"now()-interval '16 days'"});
      const token = String(i).repeat(43);
      const age = name === "new" ? 2 : 10;
      await pool.query(
        `INSERT INTO playne_challenges(token,run_id,browser_hash,created_at,share_v2_at)
         VALUES($1,$2,$3,now()-$4*interval '1 day',now()-$5*interval '1 day')`,
        [token,source,hash("source" + i),name === "reused" ? 14 : age,age],
      );
      if (name === "unfinished") continue;
      for (let j = 0; j < (name === "retry" ? 2 : 1); j++) {
        const id = await finish("target" + i, {game,comparison:true,
          at:name === "late" || name === "new" ? "now()-interval '1 day'" : "now()-interval '4 days'"});
        await pool.query("UPDATE playne_games SET challenge=$1 WHERE id=$2", [
          {comparison:true,comparisonToken:token,...(name === "retry" && {retryOf:source})},id,
        ]);
      }
    }
    const report = await read();
    expect(report.inviteBaseline).toMatchObject({links:293,finished:25});
    expect(report.invites[0]).toMatchObject({game:"naglaz",links:5,finished:4,comparable:4,mature:3,finished_week:1});
    expect(report.invites[1]).toMatchObject({game:"malokto",comparable:0,mature:0,finished_week:0});
    for (const filter of ["?days=7","?viewport=wide","?channel=search"])
      expect((await read(filter)).inviteBaseline).toBeNull();
  });
  it("keeps all reports owner-only, even for an authenticated player", async () => {
    expect((await get(report)).statusCode).toBe(401);
    expect((await get(report, auth("b"))).statusCode).toBe(403);
    expect((await get("/api/account", auth("b"))).json()).not.toHaveProperty("retentionReportAvailable");
    expect((await get("/api/account", auth("a"))).json().retentionReportAvailable).toBe(true);
    expect((await get(report + "?days=99", auth("a"))).statusCode).toBe(400);
    await entrySeen(pool, "paid.home.wide", hash("a"), owner, owner);
    await finish("a", { owner });
    await finish("a", { owner });
    const r = await read();
    expect(r.entries[0].total).toBe(0);
    expect(r.test.arms.map((a) => a.assigned)).toEqual([0, 0]);
    expect(JSON.stringify(r)).not.toContain(owner);
  });

  it("balances repeats and switches, keeps ITT, deduplicates events, rejects foreign browsers", async () => {
    const first = await finish("x");
    expect((await get(path(first), guest("x"))).json().offer).toBeNull();
    const x = await finish("x");
    await finish("y");
    const y = await finish("y", { game: "colorfle" });
    const arms = (await read()).test.arms;
    expect(arms.map((a) => a.assigned)).toEqual([1, 1]);
    expect(arms.map((a) => a.results)).toEqual([0, 0]);
    const options = await Promise.all(
      [
        [x, "x"],
        [y, "y"],
      ].map(async ([id, s]) => ({ id, s, ...(await get(path(id), guest(s))).json().offer })),
    );
    const a = options.find((t) => t.arm === "A")!,
      b = options.find((t) => t.arm === "B")!;
    expect(a.action).toBe("control");
    expect(b.action).toBe("start");
    expect((await get(path(b.id), guest(a.s))).json().offer).toBeNull();
    expect((await post(a.id, a.s, "click")).json().ok).toBe(false);
    expect((await post(b.id, a.s, "click")).json().ok).toBe(false);
    expect((await post(b.id, b.s, "win")).statusCode).toBe(400);
    for (const step of ["click", "view", "result", "click"])
      expect((await post(b.id, b.s, step)).json().ok).toBe(true);
    await pool.query("UPDATE playne_games SET owner_id=$1 WHERE id=$2", [player, b.id]);
    expect((await get(path(b.id), guest(b.s))).json().offer).toBeNull();
    expect((await get(path(b.id), guest(b.s) + "; " + auth("b"))).json().offer.arm).toBe("B");
    await finish(b.s, { game: "geo", mode: "daily", owner: player });
    expect((await read()).test.arms[1]).toMatchObject({
      assigned: 1,
      views: 1,
      clicks: 1,
      results: 1,
      route_finish: 1,
      route_start: 1,
      mature: 0,
      returned: 0,
    });
    expect((await get(path(b.id), guest(b.s) + "; " + auth("b"))).json().offer).toBeNull();
  });

  it("offers resume and tomorrow, never an extra daily attempt", async () => {
    await finish("s");
    const id = await finish("s");
    await pool.query("UPDATE playne_route_test SET arm='B'");
    await pool.query(
      "INSERT INTO playne_games(browser_hash,game,mode,challenge) VALUES($1,'geo','daily',$2)",
      [hash("s"), { day: geoDailyDate() }],
    );
    expect((await get(path(id), guest("s"))).json().offer.action).toBe("continue");
    await finish("d");
    const done = await finish("d", { game: "geo", mode: "daily" });
    await pool.query("UPDATE playne_route_test SET arm='B'");
    expect((await get(path(done), guest("d"))).json().offer.action).toBe("tomorrow");
    expect((await post(done, "d", "click")).json().ok).toBe(false);
    expect((await read()).test.arms[1].route_eligible).toBe(1);
    await pool.query("UPDATE playne_route_test SET day=day-1");
    expect((await get(path(done), guest("d"))).json().offer).toBeNull();
  });

  it("does not recruit older users, private comparisons, third games or games across midnight", async () => {
    await finish("x", { at: "now()-interval '31 minutes'" });
    await finish("x");
    await finish("x");
    await finish("z", { owner: player, at: "now()-interval '5 days'" });
    await finish("w", { owner: player });
    await finish("w", { owner: player });
    await finish("v", { comparison: true });
    await finish("v");
    await finish("n", {
      at: "(date_trunc('day',now() AT TIME ZONE 'Europe/Moscow') - interval '24 hours 1 min') AT TIME ZONE 'Europe/Moscow'",
    });
    await finish("n", {
      at: "(date_trunc('day',now() AT TIME ZONE 'Europe/Moscow') - interval '23 hours 59 min') AT TIME ZONE 'Europe/Moscow'",
    });
    expect((await pool.query("SELECT * FROM playne_route_test")).rows).toHaveLength(0);
  });

  it("keeps one allocation for simultaneous finishes and retains the original assignment", async () => {
    await Promise.all([finish("p"), finish("p")]);
    const old = (await pool.query("SELECT * FROM playne_route_test")).rows;
    expect(old).toHaveLength(1);
    await finish("p");
    expect((await pool.query("SELECT * FROM playne_route_test")).rows).toEqual(old);
  });

  it("uses the later completion time even when transaction start order is reversed", async () => {
    const at = (m: number) =>
      `((now() AT TIME ZONE 'Europe/Moscow')::date + time '00:0${m}') AT TIME ZONE 'Europe/Moscow'`;
    await finish("r", { at: at(2) });
    const id = await finish("r", { at: at(1) });
    expect((await get(path(id), guest("r"))).json().offer).toBeTruthy();
    expect((await read()).test.arms.reduce((n, x) => n + x.follow, 0)).toBe(0);
  });

  it("retains unfinished route starts after cleanup without counting just a landing", async () => {
    await finish("e");
    await finish("e");
    const total = async () => (await read()).test.arms.reduce((n, x) => n + x.route_start, 0);
    await get("/api/geo/daily", guest("e"));
    expect(await total()).toBe(0);
    const go = () =>
      app.inject({
        method: "POST",
        url: "/api/games",
        headers: { cookie: guest("e"), origin },
        payload: { game: "geo", mode: "daily", geoRulesVersion: GEO_SCORE_VERSION },
      });
    const start = await go();
    expect(start.statusCode, start.body).toBe(200);
    expect((await go()).json().id).toBe(start.json().id);
    expect(await total()).toBe(1);
    await pool.query("DELETE FROM playne_games WHERE id=$1", [start.json().id]);
    expect(await total()).toBe(1);
    expect((await read()).test.arms.reduce((n, x) => n + x.route_finish, 0)).toBe(0);
  });

  it("distinguishes open, accepted, unanswered and timed-out rounds without exposing text", async () => {
    await get("/api/me", guest("i"), "social.malokto.compact");
    await pool.query(
      `INSERT INTO playne_games(browser_hash,game,mode,challenge,answers)
      VALUES($1,'malokto','daily',$2,$3),($1,'perception','daily',$2,$4)`,
      [
        hash("i"),
        { rounds: { 0: 1, 1: 2, 2: 3 } },
        JSON.stringify([{ name: null }, { name: "private-example" }]),
        JSON.stringify([{ score: 17 }]),
      ],
    );
    const r = await read("?channel=social");
    expect(r.daily[0]).toMatchObject({ game: "malokto", starts: 1, finished: 0, rounds: 2, timeouts: 1 });
    expect(r.daily[0].stages.slice(0, 4)).toEqual([
      { opened: 1, answered: 1, timeouts: 1 },
      { opened: 1, answered: 1, timeouts: 0 },
      { opened: 1, answered: 0, timeouts: 0 },
      { opened: 0, answered: 0, timeouts: 0 },
    ]);
    expect(r.daily[1].stages[0]).toEqual({ opened: 1, answered: 1, timeouts: 0 });
    expect((await read("?channel=paid")).daily).toEqual([]);
    expect(JSON.stringify(r)).not.toContain("private-example");
  });

  it("stops at 385 per arm, even if multiple finishes arrive together, and never reopens", async () => {
    await pool.query(`WITH runs AS (
        INSERT INTO playne_games(browser_hash,game,mode,challenge,completed_at)
        SELECT lpad(i::text,64,'0'),'naglaz','classic','{}',now() FROM generate_series(1,768) AS i
        RETURNING id,browser_hash
      ) INSERT INTO playne_route_test(browser_hash,run_id,arm,day,was_guest,already_done)
        SELECT browser_hash,id,CASE WHEN right(browser_hash,1)::int%2=0 THEN 'A' ELSE 'B' END,
          (now() AT TIME ZONE 'Europe/Moscow')::date,true,false FROM runs`);
    const visitors = ["f", "g", "h", "i"];
    await Promise.all(visitors.map((s) => finish(s)));
    await Promise.all(visitors.map((s) => finish(s)));
    const { test } = await read();
    expect(test.stopped).not.toBeNull();
    expect(test.final).toBe(false);
    expect(test.arms.map((a) => a.assigned)).toEqual([385, 385]);
    await pool.query(readFileSync("server/schema.sql", "utf8"));
    await finish("w");
    await finish("w");
    expect((await read()).test.stopped).toBe(test.stopped);
    expect((await pool.query("SELECT count(*)::int AS n FROM playne_route_test")).rows[0].n).toBe(770);
  });

  it("counts a return on day seven, not day eight, and freezes aggregate results", async () => {
    const at = (day: number, min: number) =>
      `(((now() AT TIME ZONE 'Europe/Moscow')::date-${day}) + time '12:0${min}') AT TIME ZONE 'Europe/Moscow'`;
    for (const s of ["v", "u"]) {
      await finish(s, { at: at(9, 1) });
      await finish(s, { at: at(9, 2) });
      await finish(s, { at: at(s === "v" ? 2 : 1, 1) });
    }
    await pool.query("UPDATE playne_route_plan SET closed_at=now()");
    await maintainRetention(pool, owner);
    const result = (await read()).test;
    expect(result.final).toBe(true);
    expect(result.arms.map((x) => x.mature)).toEqual([1, 1]);
    expect(result.arms.reduce((n, x) => n + x.returned, 0)).toBe(1);
    await pool.query("UPDATE playne_route_test SET assigned_at=now()-interval '181 days'");
    await maintainRetention(pool, owner);
    expect((await pool.query("SELECT * FROM playne_route_test")).rowCount).toBe(0);
    expect((await read()).test).toEqual(result);
  });

  it("counts an ordinary recommendation after login and a full return from a linked device", async () => {
    const time = (m: number) =>
      `(((now() AT TIME ZONE 'Europe/Moscow')::date-10) + time '11:${String(m).padStart(2, "0")}') AT TIME ZONE 'Europe/Moscow'`;
    await finish("g", { at: time(1) });
    const id = await finish("g", { at: time(3) });
    await pool.query("UPDATE playne_games SET owner_id=$1 WHERE id=$2", [player, id]);
    await pool.query("UPDATE playne_route_test SET signed_at=assigned_at+interval '1 minute'");
    await finish("g", { owner: player, game: "colorfle", at: time(18) });
    await finish("h", { owner: player, at: "now()-interval '6 days'" });
    const a = (await read()).test.arms.find((x) => x.assigned === 1);
    expect(a).toMatchObject({
      follow: 1,
      follow_eligible: 1,
      suggestion_eligible: 1,
      suggestion_finished: 1,
      mature: 1,
      guests: 1,
      logins: 1,
      returned: 1,
      next_day: 0,
    });
  });

  it("removes account-linked and current-browser measurements on deletion, leaving other visitors alone", async () => {
    const uid = (await pool.query("INSERT INTO playne_users(nickname) VALUES('Local') RETURNING id"))
      .rows[0].id;
    await pool.query(
      "INSERT INTO playne_auth_sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval '1 day')",
      [hash("d"), uid],
    );
    for (const s of ["x", "z", "y"]) {
      await entrySeen(pool, "direct.home.compact", hash(s));
      await enterGrid(guest(s), randomUUID());
    }
    await finish("x", { owner: uid });
    await finish("x", { owner: uid });
    expect((await read()).test.arms.reduce((n, x) => n + x.assigned, 0)).toBe(1);
    const result = await app.inject({
      method: "POST",
      url: "/api/account/delete",
      headers: { cookie: guest("z") + "; " + auth("d"), origin },
      payload: { confirmation: "delete" },
    });
    expect(result.statusCode).toBe(200);
    expect((await pool.query("SELECT browser_hash FROM playne_grid_home")).rows).toEqual([{ browser_hash: hash("y") }]);
    expect((await pool.query("SELECT browser_hash FROM playne_entries")).rows).toEqual([
      { browser_hash: hash("y") },
    ]);
    expect((await pool.query("SELECT count(*)::int AS n FROM playne_route_test")).rows[0].n).toBe(0);
  });
});
