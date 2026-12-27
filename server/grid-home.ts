import type { Pool, PoolClient } from "pg";
import type { HomeFunnelStats } from "../src/retentionData";

type DB = Pick<PoolClient, "query">;

// The game is already locked by /ready. Attribute exactly one newly issued
// board, never an old guest trial, a comparison or a replay. Retrying /ready
// and resuming in a later round may only read the original attribution.
export async function gridOrigin(c: PoolClient, run: string, visit: string | null, first: boolean) {
  if (first && !visit) return false;
  await c.query("SAVEPOINT grid_attribution");
  try {
    if (visit && first) {
      const bound = await c.query(
        `UPDATE playne_grid_home h SET run_id=g.id,started_at=now(),
           owner_id=coalesce(h.owner_id,g.owner_id)
         FROM playne_games g
         WHERE h.visit_id=$1 AND g.id=$2 AND h.browser_hash=g.browser_hash
           AND (h.owner_id IS NULL OR h.owner_id=g.owner_id)
           AND g.game='colorfle' AND g.mode='grid'
           AND (g.challenge->>'comparison') IS DISTINCT FROM 'true'
           AND h.started_at IS NULL AND h.opened_at<=g.created_at
           AND h.opened_at>=now()-interval '30 minutes'`,
        [visit, run],
      );
      return bound.rowCount ? "start" : false;
    }
    const match = await c.query("SELECT visit_id=$2 AS same FROM playne_grid_home WHERE run_id=$1", [run, visit]);
    if (!match.rowCount) return false;
    return match.rows[0].same ? "start" : "resume";
  } catch {
    await c.query("ROLLBACK TO SAVEPOINT grid_attribution");
    console.error("Playne grid start metrics unavailable");
    return false;
  } finally {
    await c.query("RELEASE SAVEPOINT grid_attribution");
  }
}

export async function gridHomeStats(
  db: Pool, admin: string, days: number, channel: string, viewport: string,
): Promise<HomeFunnelStats> {
  const { rows } = await db.query<HomeFunnelStats>(
    `WITH visits AS (
      SELECT h.browser_hash,coalesce(h.owner_id,g.owner_id)::text AS account,
        h.opened_at,h.started_at,g.completed_at
      FROM playne_grid_home h
      LEFT JOIN playne_entries e ON e.browser_hash=h.browser_hash
      LEFT JOIN playne_games g ON g.id=h.run_id
      WHERE h.clicked_at>=now()-$1*interval '1 day'
        AND ($2='all' OR e.channel=$2) AND ($3='all' OR h.viewport=$3)
        AND h.owner_id IS DISTINCT FROM $4 AND g.owner_id IS DISTINCT FROM $4
        AND NOT coalesce(e.owner_traffic,false)
        AND NOT EXISTS(SELECT 1 FROM playne_games own WHERE own.owner_id=$4 AND own.browser_hash=h.browser_hash)
    ), known AS (
      SELECT browser_hash,min(account) AS account FROM visits
      GROUP BY browser_hash HAVING count(DISTINCT account)=1
    ), players AS (
      SELECT bool_or(v.opened_at IS NOT NULL) AS opened,
        bool_or(v.started_at IS NOT NULL) AS started,
        bool_or(v.completed_at IS NOT NULL) AS finished
      FROM visits v LEFT JOIN known k USING(browser_hash)
      GROUP BY coalesce(v.account,k.account,v.browser_hash::text)
    )
    SELECT count(*)::int AS clicks,count(*) FILTER(WHERE opened)::int AS opens,
      count(*) FILTER(WHERE started)::int AS starts,count(*) FILTER(WHERE finished)::int AS finishes
    FROM players`,
    [days, channel, viewport, admin],
  );
  return rows[0];
}
