import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { Pool } from "pg";
import { geoFlags, geoReasons, geoStages, loadingStages, type GeoDiagnostic } from "../src/geoDiagnostics";
import { validGeoMode } from "../src/geo";

function validSnapshot(value: unknown): value is GeoDiagnostic {
  if (!value || typeof value !== "object") return false;
  const d = value as GeoDiagnostic;
  const key = (v: unknown, dict: object) => typeof v === "string" && Object.hasOwn(dict, v);
  const duration = (v: number) => Number.isInteger(v) && v >= 0 && v <= 86_400_000;
  return Number.isInteger(d.round) && d.round >= 1 && d.round <= 5 &&
    (d.viewport === "wide" || d.viewport === "compact") &&
    key(d.stage, geoStages) && duration(d.elapsed) &&
    (d.load === undefined || (duration(d.load) && d.load <= d.elapsed)) &&
    (d.longestStage === undefined && d.longestMs === undefined ||
      d.longestStage !== undefined && loadingStages.includes(d.longestStage) &&
      d.longestMs !== undefined && duration(d.longestMs) && d.longestMs <= (d.load ?? d.elapsed)) &&
    (d.place === undefined || (typeof d.place === "string" && d.place.length <= 100)) &&
    Array.isArray(d.steps) && d.steps.length <= Object.keys(geoStages).length &&
    d.steps.every(step => key(step, geoStages)) && d.steps.includes(d.stage) &&
    Array.isArray(d.flags) && d.flags.length <= geoFlags.length && d.flags.every(flag => geoFlags.includes(flag)) &&
    (d.reason === undefined && d.problem === undefined ||
      key(d.reason, geoReasons) && key(d.problem, geoStages));
}

// Each update carries all known milestones. Merge rather than overwrite so a
// delayed beacon, another tab or resuming a round cannot erase a completed step.
const upsert = `INSERT INTO playne_geo_steps AS old
 (run_id,round,mode,player,viewport,stage,steps,flags,reason,problem,location_key,elapsed_ms,load_ms,longest_stage,longest_ms)
 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
 ON CONFLICT (run_id,round) DO UPDATE SET
 steps=ARRAY(SELECT DISTINCT unnest(old.steps || excluded.steps)),
 flags=ARRAY(SELECT DISTINCT unnest(old.flags || excluded.flags)),
 stage=CASE WHEN excluded.elapsed_ms>=old.elapsed_ms THEN excluded.stage ELSE old.stage END,
 elapsed_ms=greatest(old.elapsed_ms,excluded.elapsed_ms),
 load_ms=coalesce(old.load_ms,excluded.load_ms),
 longest_stage=CASE WHEN old.load_ms IS NULL THEN excluded.longest_stage ELSE old.longest_stage END,
 longest_ms=CASE WHEN old.load_ms IS NULL THEN excluded.longest_ms ELSE old.longest_ms END,
 reason=coalesce(excluded.reason,old.reason), problem=coalesce(excluded.problem,old.problem),
 location_key=CASE WHEN excluded.reason IS NULL THEN old.location_key ELSE excluded.location_key END,
 updated_at=now()`;

export function registerGeoDiagnostics(
  app: FastifyInstance, pool: Pool, adminId: string | undefined,
  owned: (req: FastifyRequest, reply: FastifyReply, id: unknown) => Promise<any>,
  requireUser: (req: FastifyRequest) => Promise<{ id: string }>,
) {
  app.post("/api/games/:id/geo-steps", {
    bodyLimit: 1600, config: { rateLimit: { max: 100, timeWindow: "1 minute" } },
  }, async (req, reply) => {
    const d = req.body;
    if (!validSnapshot(d)) return reply.code(400).send({ error: "Некорректный этап" });
    const run = await owned(req, reply, (req.params as { id: string }).id);
    if (run.game !== "geo" || d.round > run.answers.length + 1)
      return reply.code(409).send({ error: "Раунд недоступен" });
    if (adminId && run.owner_id === adminId) return reply.code(204).send();
    const flags = new Set(d.flags);
    // A client cannot declare an answer accepted by the server.
    flags.delete("confirmed");
    if (run.answers.length >= d.round) flags.add("confirmed");
    const assigned = run.challenge.places[d.round - 1]?.id;
    const location = d.place && run.challenge.unavailable?.includes(d.place) ? d.place : assigned;
    await pool.query(upsert, [run.id,d.round,run.mode,run.owner_id ? "account" : "guest",
      d.viewport,d.stage,[...new Set(d.steps)],[...flags],d.reason,d.problem,location,d.elapsed,d.load,d.longestStage,d.longestMs]);
    if (run.mode==="daily" && d.problem) {
      await pool.query(`UPDATE playne_route_test SET route_error=true
        WHERE browser_hash=$1 AND day=$2 AND assigned_at<=now() AND NOT already_done AND NOT route_error`,
        [run.browser_hash,run.challenge.day]).catch(()=>console.error("Route error metric unavailable"));
    }
    return reply.code(204).send();
  });

  app.get("/api/geo/report", async (req, reply) => {
    const viewer = await requireUser(req);
    if (!adminId || adminId !== viewer.id)
      return reply.code(403).send({ error: "Недостаточно прав." });
    const { days = "7", mode = "all", viewport = "all", player = "all" } = req.query as Record<string, string>;
    if (!["1","7","28"].includes(days) || (mode !== "all" && !validGeoMode(mode)) ||
        !["all","compact","wide"].includes(viewport) || !["all","guest","account"].includes(player))
      return reply.code(400).send({ error: "Проверь фильтры" });
    // Count one round once. Derive confirmation from the game as well, even
    // when the tab disappeared immediately after the player pressed Answer.
    const { rows } = await pool.query(`
      WITH rounds AS (
        SELECT s.*, ('confirmed'=ANY(flags) OR coalesce(jsonb_array_length(g.answers),0)>=s.round) AS accepted,
          ('advanced'=ANY(flags) OR coalesce(jsonb_array_length(g.answers),0)>s.round OR
            EXISTS(SELECT 1 FROM playne_geo_steps later WHERE later.run_id=s.run_id AND later.round=s.round+1)) AS advanced,
          s.updated_at < now() - interval '30 minutes' AS quiet,
          ('ready'=ANY(steps)) AS ready,
          (flags && ARRAY['auto','manual','server_retry','replacement']) AS retried
        FROM playne_geo_steps s LEFT JOIN playne_games g ON g.id=s.run_id
        WHERE s.created_at >= now()-$1::int*interval '1 day'
          AND ($2='all' OR s.mode=$2) AND ($3='all' OR s.viewport=$3) AND ($4='all' OR s.player=$4)
      ), data AS (
        SELECT *, CASE WHEN NOT quiet THEN NULL
          WHEN accepted AND round<5 AND NOT advanced THEN 'result'
          WHEN accepted THEN NULL
          WHEN 'submit'=ANY(steps) THEN 'submit' WHEN 'pin'=ANY(steps) THEN 'pin'
          WHEN 'map'=ANY(steps) THEN 'map' WHEN 'look'=ANY(steps) THEN 'look'
          WHEN ready THEN 'ready' ELSE stage END AS stopped
        FROM rounds
      )
      SELECT json_build_object(
        'rounds', (SELECT json_agg(r ORDER BY round) FROM (
          SELECT round,count(*) AS starts,count(*) FILTER (WHERE ready) AS ready,
            count(*) FILTER (WHERE 'look'=ANY(steps)) AS look, count(*) FILTER (WHERE 'map'=ANY(steps)) AS map,
            count(*) FILTER (WHERE 'pin'=ANY(steps)) AS pin, count(*) FILTER (WHERE 'submit'=ANY(steps)) AS submit,
            count(*) FILTER (WHERE accepted) AS answers,
            count(*) FILTER (WHERE 'failed'=ANY(flags)) AS failed,
            count(*) FILTER (WHERE retried) AS retried, count(*) FILTER (WHERE retried AND 'recovered'=ANY(flags)) AS recovered,
            count(*) FILTER (WHERE stopped IS NOT NULL AND NOT accepted) AS lost,
            percentile_disc(0.5) WITHIN GROUP (ORDER BY load_ms) FILTER (WHERE NOT 'hidden'=ANY(flags)) AS median,
            percentile_disc(0.9) WITHIN GROUP (ORDER BY load_ms) FILTER (WHERE NOT 'hidden'=ANY(flags)) AS slow
          FROM data GROUP BY round
        ) r),
        'delays', (SELECT json_agg(r ORDER BY n DESC) FROM (
          SELECT longest_stage AS stage, count(*) AS n,
            percentile_disc(0.5) WITHIN GROUP (ORDER BY longest_ms) AS median,
            count(*) FILTER (WHERE quiet AND NOT accepted) AS lost
          FROM data WHERE ready AND load_ms>=5000 AND longest_stage IS NOT NULL AND NOT 'hidden'=ANY(flags)
          GROUP BY longest_stage
        ) r),
        'stops', (SELECT json_agg(r ORDER BY n DESC) FROM (
          SELECT stopped AS stage,count(*) AS n,count(*) FILTER (WHERE 'exit'=ANY(flags)) AS exits,
            count(*) FILTER (WHERE 'failed'=ANY(flags) AND NOT ready) AS error,
            count(*) FILTER (WHERE 'offline'=ANY(flags)) AS offline
          FROM data WHERE stopped IS NOT NULL GROUP BY stopped
        ) r),
        'issues', (SELECT json_agg(r ORDER BY n DESC) FROM (
          SELECT problem AS stage, reason,count(*) AS n,count(*) FILTER (WHERE retried AND 'recovered'=ANY(flags)) AS recovered,
            count(*) FILTER (WHERE 'failed'=ANY(flags)) AS errors,
            count(*) FILTER (WHERE quiet AND NOT accepted) AS lost
          FROM data WHERE reason IS NOT NULL GROUP BY problem,reason
        ) r),
        'places', (SELECT json_agg(r ORDER BY n DESC) FROM (
          SELECT location_key AS place,count(*) AS n FROM data WHERE problem IS NOT NULL AND location_key IS NOT NULL
            AND problem IN ('search','paint','display','verify')
            GROUP BY location_key HAVING count(*)>=2 ORDER BY n DESC LIMIT 8
        ) r)
      ) AS report`, [Number(days), mode, viewport, player]);
    return rows[0].report;
  });
}
