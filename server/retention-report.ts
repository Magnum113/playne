import type { Pool } from "pg";
import { discoveryReport } from "./discovery-report";
import type { ArmRow, EntryRow, RetentionData, TestSnapshot } from "../src/retentionData";

// Keep the original links for assignments that predate personalised cards.
const legacyTargets = {
  perception: "naglaz", geo: "naglaz", naglaz: "colorfle", colorfle: "circle",
  circle: "pressure", flow: "line", pressure: "line", malokto: "perception", line: "flash",
};

// Never split the primary test by post-assignment actions. Restrict source
// filters to the independent acquisition report below.
async function testSnapshot(pool: Pool, admin: string): Promise<TestSnapshot> {
  const plan = (
    await pool.query(`
    SELECT started_at,closed_at,final_report FROM playne_route_plan WHERE name='route_v1'`)
  ).rows[0];
  if (plan.final_report) return plan.final_report;
  const { rows: arms } = await pool.query<ArmRow>(
    `
    WITH members AS (
      SELECT t.*, g.owner_id, t.assigned_at AS second_at, nullif(coalesce(t.suggestion,$2::jsonb->>g.game),'none') AS suggested,
        (t.day+1)::timestamp AT TIME ZONE 'Europe/Moscow' AS tomorrow,
        (t.day+2)::timestamp AT TIME ZONE 'Europe/Moscow' AS day_two,
        (t.day+8)::timestamp AT TIME ZONE 'Europe/Moscow' AS end_at
      FROM playne_route_test t JOIN playne_games g ON g.id=t.run_id
      WHERE g.owner_id IS DISTINCT FROM $1 AND NOT EXISTS (
        SELECT 1 FROM playne_games own WHERE own.owner_id=$1 AND own.browser_hash=t.browser_hash)
        AND NOT EXISTS(SELECT 1 FROM playne_entries e WHERE e.browser_hash=t.browser_hash AND e.owner_traffic)
    ), outcome AS (
      SELECT m.*, a.followed, a.played_suggestion, a.back_at, r.started, r.finished,
        now() >= second_at + interval '30 minutes' AS follow_mature,
        now() >= end_at AS mature
      FROM members m
      CROSS JOIN LATERAL (
        SELECT bool_or(x.completed_at<=m.second_at+interval '30 minutes') AS followed,
          bool_or(x.game=m.suggested AND x.completed_at<=m.second_at+interval '30 minutes') AS played_suggestion,
          min(x.completed_at) FILTER(WHERE x.completed_at>=m.tomorrow) back_at
        FROM playne_games x
        WHERE (x.browser_hash=m.browser_hash OR x.owner_id=m.owner_id)
        AND x.completed_at>m.second_at AND x.completed_at<m.end_at
        AND (x.challenge->>'comparison') IS DISTINCT FROM 'true'
      ) a
      CROSS JOIN LATERAL (
        SELECT bool_or(x.created_at>=m.second_at AND x.created_at<m.tomorrow) AS started,
          bool_or(x.completed_at>m.second_at AND x.completed_at<m.tomorrow) AS finished
        FROM playne_games x
        WHERE x.game='geo' AND x.mode='daily' AND x.challenge->>'day'=m.day::text
          AND (x.browser_hash=m.browser_hash OR x.owner_id=m.owner_id)
      ) r
    )
    SELECT arms.arm,
      count(run_id)::int assigned, count(result_at)::int results, count(viewed_at)::int views,
      count(clicked_at)::int clicks,
      count(*) FILTER(WHERE NOT already_done)::int route_eligible,
      count(*) FILTER(WHERE NOT already_done AND (route_started_at IS NOT NULL OR started))::int route_start,
      count(*) FILTER(WHERE NOT already_done AND finished)::int route_finish,
      count(*) FILTER(WHERE NOT already_done AND route_error)::int errors,
      count(*) FILTER(WHERE follow_mature)::int follow_eligible,
      count(*) FILTER(WHERE follow_mature AND followed)::int follow,
      count(*) FILTER(WHERE follow_mature AND suggested IS NOT NULL)::int suggestion_eligible,
      count(*) FILTER(WHERE follow_mature AND played_suggestion)::int suggestion_finished,
      count(*) FILTER(WHERE was_guest AND follow_mature)::int guests,
      count(*) FILTER(WHERE was_guest AND follow_mature AND signed_at<=second_at+interval '30 minutes')::int logins,
      count(*) FILTER(WHERE mature)::int mature,
      count(back_at) FILTER(WHERE mature)::int returned,
      count(*) FILTER(WHERE mature AND back_at<day_two)::int next_day
    FROM (VALUES ('A'),('B')) arms(arm) LEFT JOIN outcome o ON o.arm=arms.arm
    GROUP BY arms.arm ORDER BY arms.arm`,
    [admin, legacyTargets],
  );
  return {
    started: plan.started_at.toISOString(),
    stopped: plan.closed_at?.toISOString() ?? null,
    final: false,
    arms,
  };
}

export async function retentionReport(
  pool: Pool,
  admin: string,
  days: number,
  channel: string,
  viewport: string,
): Promise<RetentionData> {
  const { rows: entries } = await pool.query<EntryRow>(
    `
    WITH seen AS (
      SELECT *, NOT returning_player AS fresh,
        (first_at AT TIME ZONE 'Europe/Moscow')::date+8 <= (now() AT TIME ZONE 'Europe/Moscow')::date AS mature
      FROM playne_entries e WHERE NOT owner_traffic AND created_at>=now()-$1*interval '1 day'
        AND ($2='all' OR channel=$2) AND ($3='all' OR viewport=$3)
        AND NOT EXISTS(SELECT 1 FROM playne_games g WHERE g.owner_id=$4 AND g.browser_hash=e.browser_hash)
    )
    SELECT CASE WHEN grouping(channel)=0 THEN 'channel' WHEN grouping(landing)=0 THEN 'landing'
      WHEN grouping(first_game)=0 THEN 'first' ELSE 'all' END AS dimension,
      coalesce(channel,landing,first_game,'all') AS key,
      count(*)::int AS total, count(*) FILTER(WHERE fresh)::int AS new_visits,
      count(first_at) FILTER(WHERE fresh)::int AS finished, count(signed_at) FILTER(WHERE fresh)::int AS signed,
      count(*) FILTER(WHERE fresh AND mature)::int AS mature,
      count(returned_at) FILTER(WHERE fresh AND mature)::int AS returned
    FROM seen GROUP BY GROUPING SETS((),(channel),(landing),(first_game))
    HAVING grouping(first_game)=1 OR first_game IS NOT NULL
    ORDER BY total DESC, key`,
    [days, channel, viewport, admin],
  );
  const { rows: daily } = await pool.query<RetentionData["daily"][number]>(
    `
    WITH runs AS (
    SELECT g.game,g.completed_at,g.challenge->'rounds' AS opened,g.answers
    FROM playne_games g LEFT JOIN playne_entries e USING(browser_hash)
    WHERE g.game IN ('malokto','perception') AND g.mode='daily'
    AND g.created_at>=now()-$1*interval '1 day' AND ($2='all' OR e.channel=$2)
    AND ($3='all' OR e.viewport=$3) AND g.owner_id IS DISTINCT FROM $4
    AND NOT coalesce(e.owner_traffic,false) AND (g.challenge->>'comparison') IS DISTINCT FROM 'true'
    AND NOT EXISTS(SELECT 1 FROM playne_games own WHERE own.owner_id=$4 AND own.browser_hash=g.browser_hash)
    ), stages AS (
      SELECT game,step,count(*)::int starts,count(completed_at)::int finished,
        count(*) FILTER(WHERE opened ? step::text OR jsonb_array_length(answers)>step)::int AS opened,
        count(*) FILTER(WHERE jsonb_array_length(answers)>step)::int AS answered,
        count(*) FILTER(WHERE game='malokto' AND answers->step->'name'='null'::jsonb)::int AS timeouts
      FROM runs CROSS JOIN generate_series(0,4) AS n(step)
      GROUP BY game,step
    )
    SELECT game,max(starts) AS starts,max(finished) AS finished,
      sum(answered)::int AS rounds,sum(timeouts)::int AS timeouts,
      jsonb_agg(jsonb_build_object('opened',opened,'answered',answered,'timeouts',timeouts)
                ORDER BY step) AS stages
    FROM stages GROUP BY game ORDER BY game`,
    [days, channel, viewport, admin],
  );
  return { entries, daily, test: await testSnapshot(pool, admin), ...await discoveryReport(pool, admin, days, channel, viewport) };
}

// Keep an anonymous aggregate after all the seven-day observation windows.
// A late cleanup or a redeploy must never re-open the experiment.
export async function maintainRetention(pool: Pool, admin?: string) {
  await pool.query(`UPDATE playne_route_plan SET closed_at=now()
    WHERE name='route_v1' AND closed_at IS NULL AND started_at<=now()-interval '150 days'`);
  if (admin) {
    const ready = await pool.query(`SELECT 1 FROM playne_route_plan
      WHERE name='route_v1' AND closed_at IS NOT NULL AND final_report IS NULL
      AND NOT EXISTS(SELECT 1 FROM playne_route_test WHERE day+8>(now() AT TIME ZONE 'Europe/Moscow')::date)`);
    if (ready.rowCount) {
      const result = await testSnapshot(pool, admin);
      await pool.query(
        `UPDATE playne_route_plan SET final_report=$1 WHERE name='route_v1' AND final_report IS NULL`,
        [JSON.stringify({ ...result, final: true })],
      );
    }
  }
  await pool.query("DELETE FROM playne_entries WHERE created_at<now()-interval '180 days'");
  await pool.query("DELETE FROM playne_grid_home WHERE clicked_at<now()-interval '180 days'");
  await pool.query("DELETE FROM playne_race_home WHERE clicked_at<now()-interval '180 days'");
  await pool.query("DELETE FROM playne_route_test WHERE assigned_at<now()-interval '180 days'");
}
