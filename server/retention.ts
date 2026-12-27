import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { randomInt } from "node:crypto";
import { parseEntry } from "../src/entrySource";
import { ROUTE_TARGET as TARGET } from "../src/retentionData";
import { findDailyGeoRun } from "./geo-daily";
import { geoDailyDate } from "../src/geoDaily";
import { retentionReport } from "./retention-report";
import { suggestedAtFinish } from "./result-targets";

type DB = Pick<PoolClient, "query">;
type Access = {
  browser: (req: FastifyRequest, reply: FastifyReply) => string;
  user: (req: FastifyRequest) => Promise<{ id: string } | null>;
  requireUser: (req: FastifyRequest) => Promise<{ id: string }>;
  uuid: (id: unknown) => boolean;
};

function unavailable() {
  console.error("Playne retention metrics unavailable");
}

// Called by /me and by the standalone race client. Never overwrite the first touch.
export async function entrySeen(db: DB, value: unknown, browser: string, user?: string, admin?: string) {
  const entry = parseEntry(value);
  if (!entry) return;
  await db
    .query(
      `
    INSERT INTO playne_entries(browser_hash,channel,landing,viewport,returning_player,owner_traffic,search_engine,search_guide)
    SELECT $1,$2,$3,$4,
      EXISTS(SELECT 1 FROM playne_games WHERE browser_hash=$1 AND completed_at IS NOT NULL)
      OR EXISTS(SELECT 1 FROM playne_games WHERE owner_id=$5 AND completed_at IS NOT NULL)
      OR EXISTS(SELECT 1 FROM playne_race_runs WHERE (browser_hash=$1 OR owner_id=$5) AND completed_at IS NOT NULL),
      $6::uuid IS NOT NULL AND ($5 IS NOT DISTINCT FROM $6 OR
        EXISTS(SELECT 1 FROM playne_games WHERE owner_id=$6 AND browser_hash=$1)), $7, $8
    WHERE NOT EXISTS (SELECT 1 FROM playne_entries WHERE browser_hash=$1)
    ON CONFLICT(browser_hash) DO NOTHING`,
      [browser, entry.channel, entry.landing, entry.viewport, user ?? null, admin ?? null, entry.engine ?? null, entry.guide ?? null],
    )
    .catch(unavailable);
}

export async function entryLogin(db: DB, hash: string, owner: boolean) {
  await db
    .query(
      `WITH marked AS (UPDATE playne_route_test SET signed_at=now()
    WHERE browser_hash=$1 AND was_guest AND signed_at IS NULL)
    UPDATE playne_entries SET signed_at=coalesce(signed_at,now()),
    owner_traffic=owner_traffic OR $2 WHERE browser_hash=$1`,
      [hash, owner],
    )
    .catch(unavailable);
}

// Unfinished daily games expire in 24 hours. Save just the first confirmed
// start (or resume) on the day of assignment, including in the control group.
export async function registerRouteStart(db: DB, hash: string, day: string, user?: string) {
  await db
    .query(
      `UPDATE playne_route_test t SET route_started_at=now()
    FROM playne_games g WHERE t.run_id=g.id AND (t.browser_hash=$1 OR g.owner_id=$3)
      AND t.day=$2 AND t.day=(now() AT TIME ZONE 'Europe/Moscow')::date
      AND NOT t.already_done AND t.route_started_at IS NULL`,
      [hash, day, user ?? null],
    )
    .catch(unavailable);
}

// Only the first completion and one return are kept. This also covers guest races
// whose replay is deleted after 24 hours. Never store raw answers in analytics.
export async function entryFinish(db: DB, browser: string, game: string) {
  await db.query(
    `
    UPDATE playne_entries SET first_game=coalesce(first_game,$2),
      first_at=coalesce(first_at,now()),
      returned_at=CASE WHEN (now() AT TIME ZONE 'Europe/Moscow')::date -
          (first_at AT TIME ZONE 'Europe/Moscow')::date BETWEEN 1 AND 7
        THEN now() END
    WHERE browser_hash=$1 AND returned_at IS NULL AND (first_at IS NULL OR
      (now() AT TIME ZONE 'Europe/Moscow')::date -
      (first_at AT TIME ZONE 'Europe/Moscow')::date BETWEEN 1 AND 7)`,
    [browser, game],
  );
}

// Run in the transaction that accepts the score. Errors in optional analytics
// must not discard the result. Concurrent finishes in two tabs share one lock.
export async function registerFinish(c: PoolClient, id: string, admin?: string) {
  await c.query("SAVEPOINT playne_metrics");
  try {
    await allocate(c, id, admin);
  } catch {
    await c.query("ROLLBACK TO SAVEPOINT playne_metrics");
    unavailable();
  }
  await c.query("RELEASE SAVEPOINT playne_metrics");
}

async function allocate(c: PoolClient, id: string, admin?: string) {
  const run = (
    await c.query(
      `
    SELECT browser_hash,owner_id,game,mode,completed_at,challenge->>'kind' AS kind,challenge->>'key' AS key
    FROM playne_games WHERE id=$1 AND completed_at IS NOT NULL
      AND (challenge->>'comparison') IS DISTINCT FROM 'true'`,
      [id],
    )
  ).rows[0];
  if (!run || (admin && run.owner_id === admin)) return;
  const hash = run.browser_hash;
  await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["route-test:" + hash]);
  await entryFinish(c, hash, run.game === "geo" && run.mode === "daily" ? "route" : run.game);
  // Exactly one prior result. Checking the same browser and any known account
  // prevents a new device or a login between games from resetting eligibility.
  const { rows } = await c.query(
    `
    WITH first_two AS (
      SELECT id,completed_at,owner_id,game,mode,challenge->>'day' AS route_day
      FROM playne_games WHERE browser_hash=$1 AND completed_at IS NOT NULL
        AND (challenge->>'comparison') IS DISTINCT FROM 'true'
      ORDER BY completed_at,created_at,id LIMIT 3
    ), earlier AS (SELECT * FROM first_two WHERE id<>$2)
    SELECT (g.completed_at AT TIME ZONE 'Europe/Moscow')::date::text AS day,
      greatest(g.completed_at,f.completed_at)::text AS assigned,
      EXISTS(SELECT 1 FROM first_two WHERE game='geo' AND mode='daily'
        AND route_day=(g.completed_at AT TIME ZONE 'Europe/Moscow')::date::text) AS done
    FROM first_two g CROSS JOIN earlier f
    WHERE g.id=$2 AND (SELECT count(*) FROM first_two)=2
      -- Transactions can acquire the browser lock in a different order than
      -- they started. The second commit decides, with the later timestamp.
      AND abs(extract(epoch FROM g.completed_at-f.completed_at))<=1800
      AND (g.completed_at AT TIME ZONE 'Europe/Moscow')::date = (f.completed_at AT TIME ZONE 'Europe/Moscow')::date
      AND (g.owner_id IS NULL OR f.owner_id IS NULL OR g.owner_id=f.owner_id)
      AND NOT EXISTS(SELECT 1 FROM playne_games old
        WHERE old.owner_id=coalesce(g.owner_id,f.owner_id) AND old.completed_at IS NOT NULL
          AND old.completed_at<=greatest(g.completed_at,f.completed_at) AND old.browser_hash<>$1
          AND (old.challenge->>'comparison') IS DISTINCT FROM 'true')
      AND NOT EXISTS(SELECT 1 FROM playne_route_test WHERE browser_hash=$1)
      AND NOT EXISTS(SELECT 1 FROM playne_entries WHERE browser_hash=$1 AND owner_traffic)
      AND NOT EXISTS(SELECT 1 FROM playne_games WHERE browser_hash=$1 AND owner_id=$3)
      AND EXISTS(SELECT 1 FROM playne_route_plan WHERE name='route_v1' AND closed_at IS NULL
        AND g.completed_at>=started_at AND now()<started_at+interval '150 days')`,
    [hash, id, admin ?? null],
  );
  if (!rows.length) return;
  const suggestion = await suggestedAtFinish(c, run);
  const plan = await c.query(
    "SELECT 1 FROM playne_route_plan WHERE name='route_v1' AND closed_at IS NULL FOR UPDATE",
  );
  if (!plan.rowCount) return;
  // Randomised pairs, so every completed block is balanced even on small traffic.
  const { a, b } = (
    await c.query(`SELECT count(*) FILTER(WHERE arm='A')::int a,
    count(*) FILTER(WHERE arm='B')::int b FROM playne_route_test`)
  ).rows[0];
  if (a + b >= TARGET * 2) return;
  const arm = a === b ? (randomInt(2) ? "A" : "B") : a < b ? "A" : "B";
  await c.query(
    `INSERT INTO playne_route_test(browser_hash,run_id,arm,day,was_guest,already_done,assigned_at,suggestion)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [hash, id, arm, rows[0].day, !run.owner_id, rows[0].done, rows[0].assigned, suggestion],
  );
  if (a + b + 1 === TARGET * 2)
    await c.query("UPDATE playne_route_plan SET closed_at=now() WHERE name='route_v1'");
}

export function registerRetention(
  app: FastifyInstance,
  pool: Pool,
  admin: string | undefined,
  access: Access,
) {
  const path = "/api/games/:id/route-offer";
  app.get(path, async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!access.uuid(id)) return { offer: null };
    const hash = access.browser(req, reply);
    const viewer = await access.user(req);
    const day = geoDailyDate();
    const row = (
      await pool.query(
        `
      SELECT t.arm, g.game FROM playne_route_test t JOIN playne_games g ON g.id=t.run_id
      WHERE t.browser_hash=$1 AND t.run_id=$2 AND t.day=$3 AND (g.owner_id IS NULL OR g.owner_id=$4)
      AND NOT EXISTS(SELECT 1 FROM playne_games n WHERE n.browser_hash=t.browser_hash
        AND n.completed_at>t.assigned_at AND (n.challenge->>'comparison') IS DISTINCT FROM 'true')`,
        [hash, id, day, viewer?.id ?? null],
      )
    ).rows[0];
    if (!row || (admin && admin === viewer?.id)) return { offer: null };
    const attempt = row.arm === "B" ? await findDailyGeoRun(pool, day, hash, viewer?.id) : undefined;
    return {
      offer: {
        arm: row.arm,
        day,
        game: row.game,
        action:
          row.arm === "A" ? "control" : !attempt ? "start" : attempt.completed_at ? "tomorrow" : "continue",
      },
    };
  });
  app.post(path, { bodyLimit: 256 }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { step } = (req.body ?? {}) as { step: string };
    if (!access.uuid(id) || !["result", "view", "click"].includes(step))
      return reply.code(400).send({ error: "Проверь данные события" });
    const hash = access.browser(req, reply);
    const viewer = await access.user(req);
    const saved = await pool.query(
      `
      UPDATE playne_route_test t SET result_at=coalesce(t.result_at,now()),
        viewed_at=CASE WHEN $3 IN ('view','click') THEN coalesce(t.viewed_at,now()) ELSE t.viewed_at END,
        clicked_at=CASE WHEN $3='click' THEN coalesce(t.clicked_at,now()) ELSE t.clicked_at END
      FROM playne_games g WHERE t.run_id=$1 AND g.id=t.run_id AND t.browser_hash=$2
        AND (g.owner_id IS NULL OR g.owner_id=$4) AND t.day=(now() AT TIME ZONE 'Europe/Moscow')::date
        AND (t.arm='B' OR $3='result') AND ($3<>'click' OR NOT t.already_done)`,
      [id, hash, step, viewer?.id ?? null],
    );
    return { ok: !!saved.rowCount };
  });
  app.get("/api/retention/report", async (req, reply) => {
    if (!admin || (await access.requireUser(req)).id !== admin)
      return reply.code(403).send({ error: "Нет доступа" });
    const { days = "28", channel = "all", viewport = "all" } = req.query as Record<string, string>;
    if (
      !["7", "28", "90"].includes(days) ||
      (channel !== "all" && !parseEntry(channel + ".home.wide")) ||
      !["all", "compact", "wide"].includes(viewport)
    )
      return reply.code(400).send({ error: "Проверь фильтры" });
    return retentionReport(pool, admin, Number(days), channel, viewport);
  });
}
