import type { Pool } from "pg";
import type { RaceHomeStats } from "../src/retentionData";

function unavailable() {
  console.error("Playne race card metrics unavailable");
}

// /start reserves an attempt at the beginning of the countdown. It proves
// that the menu loaded, but the green light may never happen.
export async function bindHomeRace(
  db: Pool, visit: string, run: string, track: "city" | "snow",
): Promise<boolean> {
  try {
    const linked = await db.query(
      `WITH eligible AS (
        UPDATE playne_race_home h SET ready_at=coalesce(h.ready_at,now()),
          owner_id=coalesce(h.owner_id,r.owner_id)
        FROM playne_race_runs r
        WHERE h.visit_id=$1 AND r.id=$2 AND h.browser_hash=r.browser_hash
          AND (h.owner_id IS NULL OR h.owner_id=r.owner_id)
          AND h.opened_at<=r.started_at AND h.opened_at>=r.started_at-interval '30 minutes'
        RETURNING h.visit_id
      )
      INSERT INTO playne_race_home_runs(run_id,visit_id,track)
      SELECT $2,visit_id,$3 FROM eligible ON CONFLICT DO NOTHING`,
      [visit, run, track],
    );
    return !!linked.rowCount;
  } catch {
    unavailable();
    return false;
  }
}

export async function raceProgress(
  db: Pool, id: string, browser: string, user: string | undefined,
  step: "ready" | "start" | "finish", run?: string,
) {
  if (step === "ready") {
    await db.query(
      `UPDATE playne_race_home SET ready_at=coalesce(ready_at,now()),
          owner_id=coalesce(owner_id,$3)
        WHERE visit_id=$1 AND browser_hash=$2 AND (owner_id IS NULL OR owner_id=$3)
          AND opened_at>=now()-interval '30 minutes'`,
      [id, browser, user ?? null],
    ).catch(unavailable);
    return;
  }
  // The actual finish is independent of saving, e.g. a race over five
  // minutes still finishes. A finish can repair a missed green-light event.
  // Match the replay minimum of 30 seconds minus the server's 2s tolerance.
  await db.query(
    `UPDATE playne_race_home_runs a SET started_at=coalesce(a.started_at,now()),
        finished_at=CASE WHEN $5 THEN coalesce(a.finished_at,now()) ELSE a.finished_at END
      FROM playne_race_runs r
      WHERE a.run_id=$1 AND a.visit_id=$2 AND r.id=a.run_id AND r.browser_hash=$3
        AND r.owner_id IS NOT DISTINCT FROM $4::uuid AND r.started_at>=now()-interval '24 hours'
        AND (NOT $5 OR r.started_at<=now()-interval '28 seconds')`,
    [run, id, browser, user ?? null, step === "finish"],
  ).catch(unavailable);
}

// An independently verified replay also confirms a finish when the client
// went away before the lightweight event arrived. Never modify race scores.
export async function verifiedHomeRace(db: Pool, run: string) {
  await db.query(
    `UPDATE playne_race_home_runs SET started_at=coalesce(started_at,now()),
      finished_at=coalesce(finished_at,now()),verified_at=coalesce(verified_at,now())
     WHERE run_id=$1 AND verified_at IS NULL`,
    [run],
  ).catch(unavailable);
}

export async function raceHomeStats(
  db: Pool, admin: string, days: number, channel: string, viewport: string,
): Promise<RaceHomeStats> {
  // Resolve guest claims while the replay exists. Signed and claimed replays
  // survive guest cleanup. Only assign anonymous visits to an unambiguous user.
  const { rows } = await db.query<RaceHomeStats>(
    `WITH visits AS (
      SELECT h.browser_hash,coalesce(h.owner_id,r.owner_id)::text AS account,
        h.opened_at,h.ready_at,a.track,a.started_at,a.finished_at,a.verified_at
      FROM playne_race_home h
      LEFT JOIN playne_race_home_runs a USING(visit_id)
      LEFT JOIN playne_race_runs r ON r.id=a.run_id
      LEFT JOIN playne_entries e ON e.browser_hash=h.browser_hash
      WHERE h.clicked_at>=now()-$1*interval '1 day'
        AND ($2='all' OR e.channel=$2) AND ($3='all' OR h.viewport=$3)
        AND h.owner_id IS DISTINCT FROM $4 AND r.owner_id IS DISTINCT FROM $4
        AND NOT coalesce(e.owner_traffic,false)
        AND NOT EXISTS(SELECT 1 FROM playne_games g WHERE g.owner_id=$4 AND g.browser_hash=h.browser_hash)
        AND NOT EXISTS(SELECT 1 FROM playne_race_runs own WHERE own.owner_id=$4 AND own.browser_hash=h.browser_hash)
    ), known AS (
      SELECT browser_hash,min(account) AS account FROM visits
      GROUP BY browser_hash HAVING count(DISTINCT account)=1
    ), players AS (
      SELECT v.*,coalesce(v.account,k.account,v.browser_hash::text) AS player
      FROM visits v LEFT JOIN known k USING(browser_hash)
    )
    SELECT count(DISTINCT player)::int AS clicks,
      count(DISTINCT player) FILTER(WHERE opened_at IS NOT NULL)::int AS opens,
      count(DISTINCT player) FILTER(WHERE ready_at IS NOT NULL)::int AS ready,
      count(DISTINCT player) FILTER(WHERE started_at IS NOT NULL)::int AS starts,
      count(DISTINCT player) FILTER(WHERE finished_at IS NOT NULL)::int AS finishes,
      count(DISTINCT player) FILTER(WHERE verified_at IS NOT NULL)::int AS verified,
      count(DISTINCT player) FILTER(WHERE track='city' AND started_at IS NOT NULL)::int AS "cityStarts",
      count(DISTINCT player) FILTER(WHERE track='city' AND finished_at IS NOT NULL)::int AS "cityFinishes",
      count(DISTINCT player) FILTER(WHERE track='snow' AND started_at IS NOT NULL)::int AS "snowStarts",
      count(DISTINCT player) FILTER(WHERE track='snow' AND finished_at IS NOT NULL)::int AS "snowFinishes"
    FROM players`,
    [days, channel, viewport, admin],
  );
  return rows[0];
}
