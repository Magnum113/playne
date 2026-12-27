import type { Pool } from "pg";
import { gridHomeStats } from "./grid-home";
import { raceHomeStats } from "./race-home";
import type { SearchRow, InviteRow, ShadeRow } from "../src/retentionData";

// Owner-only aggregates. Each source link contributes at most one to each
// conversion, even if it is sent to a group or the other player retries.
export async function discoveryReport(
  pool: Pool,
  admin: string,
  days: number,
  channel: string,
  viewport: string,
) {
  const { rows: invites } = await pool.query<InviteRow>(
    `
    WITH links AS (
      SELECT c.*, g.game, g.owner_id, g.browser_hash AS author_browser,
        (c.created_at=c.share_v2_at AND g.game IN ('geo','naglaz','circle','colorfle','pressure')) AS comparable
      FROM playne_challenges c JOIN playne_games g ON g.id=c.run_id
      LEFT JOIN playne_entries e ON e.browser_hash=c.browser_hash
      WHERE c.share_v2_at>=now()-$1*interval '1 day' AND c.revoked_at IS NULL
        AND ($2='all' OR e.channel=$2) AND ($3='all' OR e.viewport=$3)
        AND c.created_by IS DISTINCT FROM $4::uuid AND g.owner_id IS DISTINCT FROM $4::uuid
        AND NOT coalesce(e.owner_traffic,false)
        AND NOT EXISTS(SELECT 1 FROM playne_games x WHERE x.owner_id=$4 AND x.browser_hash=c.browser_hash)
    ), responses AS (
      SELECT l.run_id, r.id, r.browser_hash, r.owner_id, r.completed_at, false AS daily, false AS resumed
      FROM links l JOIN playne_games r ON r.challenge->>'comparisonToken'=l.token
      WHERE r.challenge->>'comparison'='true' AND r.created_at>=l.share_v2_at
      UNION ALL
      SELECT l.run_id, r.id, r.browser_hash, r.owner_id, r.completed_at, true, d.resumed
      FROM links l JOIN playne_daily_invites d ON d.source_run_id=l.run_id AND d.issued_at=l.created_at
      JOIN playne_games r ON r.id=d.run_id WHERE d.accepted_at>=l.share_v2_at
    )
    SELECT l.game, count(DISTINCT l.run_id)::int AS links,
      count(DISTINCT l.run_id) FILTER(WHERE l.message_copy_at IS NOT NULL OR l.link_copy_at IS NOT NULL)::int AS copied,
      count(DISTINCT l.run_id) FILTER(WHERE l.message_copy_at IS NOT NULL)::int AS messages,
      count(DISTINCT l.run_id) FILTER(WHERE l.native_share_at IS NOT NULL)::int AS shared,
      count(DISTINCT r.run_id)::int AS started,
      count(DISTINCT r.run_id) FILTER(WHERE r.completed_at IS NOT NULL)::int AS finished,
      count(DISTINCT l.run_id) FILTER(WHERE l.comparable)::int AS comparable,
      count(DISTINCT l.run_id) FILTER(WHERE l.comparable AND l.created_at<=now()-interval '168 hours')::int AS mature,
      count(DISTINCT l.run_id) FILTER(WHERE l.comparable AND l.created_at<=now()-interval '168 hours'
        AND r.completed_at<l.created_at+interval '168 hours')::int AS finished_week,
      count(DISTINCT r.browser_hash) FILTER(WHERE r.completed_at IS NOT NULL AND NOT r.resumed
        AND NOT EXISTS(SELECT 1 FROM playne_games h
          WHERE (h.browser_hash=r.browser_hash OR h.owner_id=r.owner_id)
            AND (h.completed_at,h.id)<(r.completed_at,r.id))
        AND NOT EXISTS(SELECT 1 FROM playne_race_runs h
          WHERE (h.browser_hash=r.browser_hash OR h.owner_id=r.owner_id)
            AND h.completed_at<=r.completed_at))::int AS first_finishes,
      count(DISTINCT r.run_id) FILTER(WHERE r.daily)::int AS daily,
      count(DISTINCT r.run_id) FILTER(WHERE r.resumed)::int AS resumed
    FROM links l LEFT JOIN responses r ON r.run_id=l.run_id
      AND r.browser_hash NOT IN(l.browser_hash,l.author_browser)
      AND r.owner_id IS DISTINCT FROM $4::uuid
      AND (r.owner_id IS NULL OR (r.owner_id IS DISTINCT FROM l.created_by AND r.owner_id IS DISTINCT FROM l.owner_id))
      AND NOT EXISTS(SELECT 1 FROM playne_games x WHERE x.owner_id=$4 AND x.browser_hash=r.browser_hash)
      AND NOT EXISTS(SELECT 1 FROM playne_entries e WHERE e.owner_traffic AND e.browser_hash=r.browser_hash)
    GROUP BY l.game ORDER BY links DESC,l.game`,
    [days, channel, viewport, admin],
  );

  // A landing and its guide are separate rows. Count only the game promised
  // on that page, then any other catalogue game completed after it within 24h.
  const { rows: search } = await pool.query<SearchRow>(
    `
    WITH visitors AS (
      SELECT e.browser_hash, coalesce(e.search_engine,'unknown') AS engine,
        CASE WHEN e.search_guide IS NULL THEN e.landing ELSE 'guide_'||e.search_guide END AS page,
        bool_or(g.game=coalesce(e.search_guide,e.landing)) AS started,
        min(g.completed_at) FILTER(WHERE g.game=coalesce(e.search_guide,e.landing) AND g.completed_at<e.created_at+interval '24 hours') AS finished,
        max(g.completed_at) FILTER(WHERE g.game<>coalesce(e.search_guide,e.landing) AND g.completed_at<e.created_at+interval '24 hours') AS other,
        max(g.completed_at) FILTER(WHERE g.game='colorfle' AND g.completed_at<e.created_at+interval '24 hours') AS shade,
        (SELECT max(h.completed_at) FROM playne_race_runs h WHERE h.browser_hash=e.browser_hash
          AND h.started_at>=e.created_at AND h.completed_at<e.created_at+interval '24 hours') AS race
      FROM playne_entries e LEFT JOIN playne_games g ON g.browser_hash=e.browser_hash
        AND g.created_at>=e.created_at AND g.created_at<e.created_at+interval '24 hours'
        AND (g.challenge->>'comparison') IS DISTINCT FROM 'true'
      WHERE e.channel='search' AND NOT e.returning_player AND NOT e.owner_traffic
        AND e.created_at>=now()-$1*interval '1 day' AND ($2='all' OR e.viewport=$2)
        AND coalesce(e.search_guide,e.landing) IN ('colorfle','malokto','naglaz')
        AND NOT EXISTS(SELECT 1 FROM playne_games x WHERE x.owner_id=$3 AND x.browser_hash=e.browser_hash)
      GROUP BY e.browser_hash
    )
    SELECT page,engine,count(*)::int AS visits,count(*) FILTER(WHERE started)::int AS starts,
      count(finished)::int AS finishes,count(*) FILTER(WHERE greatest(other,race)>finished)::int AS follow,
      count(*) FILTER(WHERE page IN ('naglaz','guide_naglaz') AND shade>finished)::int AS to_shade
    FROM visitors GROUP BY page,engine ORDER BY visits DESC,page,engine`,
    [days, viewport, admin],
  );

  const { rows: shade } = await pool.query<ShadeRow>(
    `
    WITH selected AS (
      SELECT g.mode,g.completed_at,g.score_units,g.answers
      FROM playne_games g LEFT JOIN playne_entries e USING(browser_hash)
      WHERE g.game='colorfle' AND g.mode IN('classic','timed','grid')
        AND g.created_at>=now()-$1*interval '1 day' AND ($2='all' OR e.channel=$2)
        AND ($3='all' OR e.viewport=$3) AND g.owner_id IS DISTINCT FROM $4
        AND NOT coalesce(e.owner_traffic,false) AND (g.challenge->>'comparison') IS DISTINCT FROM 'true'
        AND NOT EXISTS(SELECT 1 FROM playne_games own WHERE own.owner_id=$4 AND own.browser_hash=g.browser_hash)
    ), stages AS (
      SELECT mode,n,count(*)::int starts,count(completed_at)::int finishes,
        round(avg(score_units) FILTER(WHERE completed_at IS NOT NULL)/10)::int scores, count(answers->n)::int answered,
        count(*) FILTER(WHERE (answers->n->>'score')::numeric>0)::int hits,
        count(*) FILTER(WHERE answers->n->>'timedOut'='true')::int expired
      FROM selected CROSS JOIN generate_series(0,4) n GROUP BY mode,n
    )
    SELECT mode,max(starts) AS starts,max(finishes) AS finishes,max(scores) AS scores,
      jsonb_agg(jsonb_build_object('answers',answered,'hits',hits,'expired',expired) ORDER BY n) AS stages
    FROM stages GROUP BY mode ORDER BY mode`,
    [days, channel, viewport, admin],
  );
  // Frozen aggregate from the product report (challenge7 cohort A). Only
  // compare the same five games, with 168h follow-up and unfiltered senders.
  // Keep the historical counts on this authenticated endpoint only.
  const inviteBaseline = days > 7 && channel === "all" && viewport === "all"
    ? { links: 293, finished: 25, from: "2026-11-29", to: "2026-12-19" }
    : null;
  const [gridHome, raceHome] = await Promise.all([
    gridHomeStats(pool, admin, days, channel, viewport),
    raceHomeStats(pool, admin, days, channel, viewport),
  ]);
  return { invites, inviteBaseline, search, shade, gridHome, raceHome };
}
