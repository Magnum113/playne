import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { Pool } from "pg";

type Access = {
  browser: (req: FastifyRequest, reply: FastifyReply) => string;
  user: (req: FastifyRequest) => Promise<{ id: string } | null>;
  requireUser: (req: FastifyRequest) => Promise<{ id: string }>;
  uuid: (value: unknown) => boolean;
};

export function registerPressureResults(
  app: FastifyInstance,
  pool: Pool,
  admin: string | undefined,
  access: Access,
) {
  app.post(
    "/api/games/:id/pressure-result",
    { bodyLimit: 512 },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const { step, viewport, nextId } = (req.body ?? {}) as Record<
        string,
        string
      >;
      if (
        !access.uuid(id) ||
        !["view", "click", "login", "start"].includes(step) ||
        !["compact", "wide"].includes(viewport) ||
        (step === "start" ? !access.uuid(nextId) : nextId !== undefined)
      )
        return reply.code(400).send({ error: "Проверь данные события" });
      const viewer = await access.user(req);
      // Each event stands on its own: a keepalive click can arrive before its view.
      // Bind both games to the same browser and verify ownership on authenticated events.
      const logged = await pool.query(
        `
      INSERT INTO playne_pressure_results AS r(run_id,viewport,guest,clicked_at,confirmed_at,next_id)
      SELECT g.id,$2,t.run_id IS NOT NULL,
        CASE WHEN $3='click' THEN now() END, CASE WHEN $3='login' THEN now() END,n.id
      FROM playne_games g
      LEFT JOIN playne_guest_trials t ON t.game='pressure' AND t.browser_hash=g.browser_hash AND t.run_id=g.id
      LEFT JOIN playne_games n ON n.id=$6::uuid AND n.game='pressure' AND n.browser_hash=g.browser_hash
        AND n.owner_id=$5::uuid AND n.created_at>g.completed_at AND n.created_at<=now()
        AND coalesce(n.challenge->>'comparison','false')<>'true'
      WHERE g.id=$1 AND g.browser_hash=$4 AND g.game='pressure'
        AND g.completed_at BETWEEN now()-interval '30 minutes' AND now()
        AND coalesce(g.challenge->>'comparison','false')<>'true'
        AND (g.owner_id=$5::uuid OR (g.owner_id IS NULL AND t.run_id IS NOT NULL))
        AND ($3 IN ('view','click') OR (g.owner_id=$5::uuid AND g.published_at IS NOT NULL
          AND (($3='login' AND t.run_id IS NOT NULL) OR ($3='start' AND n.id IS NOT NULL))))
      ON CONFLICT (run_id) DO UPDATE SET
        clicked_at=coalesce(r.clicked_at,excluded.clicked_at),
        confirmed_at=coalesce(r.confirmed_at,excluded.confirmed_at),
        next_id=coalesce(r.next_id,excluded.next_id)
    `,
        [
          id,
          viewport,
          step,
          access.browser(req, reply),
          viewer?.id ?? null,
          nextId ?? null,
        ],
      );
      if (!logged.rowCount)
        return reply.code(404).send({ error: "Результат недоступен" });
      return reply.code(204).send();
    },
  );

  app.get("/api/pressure/report", async (req, reply) => {
    const viewer = await access.requireUser(req);
    if (!admin || viewer.id !== admin)
      return reply.code(403).send({ error: "Недостаточно прав." });
    const { days = "7", viewport = "all" } = req.query as Record<
      string,
      string
    >;
    if (
      !["1", "7", "28"].includes(days) ||
      !["all", "compact", "wide"].includes(viewport)
    )
      return reply.code(400).send({ error: "Проверь фильтры" });

    const groups = await pool.query(
      `
      WITH results AS (
        SELECT r.*,g.score_units=0 AS zero,
          CASE g.answers->0->>'reason'
            WHEN 'Одно нажатие оказалось лишним.' THEN 'extra'
            WHEN 'Здесь нажимать не нужно.' THEN 'wait'
            WHEN 'Время вышло.' THEN 'timeout'
            ELSE 'other' END AS mistake,
          g.completed_at<=now()-interval '30 minutes' AS mature,
          n.completed_at<=g.completed_at+interval '30 minutes' AS finished,
          n.score_units>g.score_units AS improved
        FROM playne_pressure_results r JOIN playne_games g ON g.id=r.run_id
        LEFT JOIN playne_games n ON n.id=r.next_id
        WHERE g.completed_at>=now()-$1::int*interval '1 day' AND ($2='all' OR r.viewport=$2)
          AND g.owner_id IS DISTINCT FROM $3::uuid
      )
      SELECT guest,zero,mistake,mature,count(*)::int AS views,count(clicked_at)::int AS clicks,
        count(confirmed_at)::int AS confirmed,count(next_id)::int AS starts,
        count(*) FILTER(WHERE finished)::int AS completed,
        count(*) FILTER(WHERE finished AND improved)::int AS improved
      FROM results GROUP BY guest,zero,mistake,mature ORDER BY views DESC`,
      [days, viewport, admin],
    );

    // Same definition as the pre-launch audit, including visits without client events.
    // The rollout boundary is the first verified exposure. Retention exceeds the longest filter.
    const outcomes =
      viewport === "all"
        ? await pool.query(
            `
      WITH bounds AS (
        SELECT greatest(now()-$1::int*interval '1 day', coalesce(min(g.completed_at),'infinity'::timestamptz)) AS since,
          '2026-11-29 00:00+03'::timestamptz AS baseline_from,
          '2026-12-27 00:00+03'::timestamptz AS baseline_until
        FROM playne_pressure_results r JOIN playne_games g ON g.id=r.run_id
      ), attempts AS MATERIALIZED (
        SELECT g.id,g.score_units,g.created_at,g.completed_at,g.browser_hash,g.published_at,
          g.completed_at>=b.baseline_from AND g.completed_at<b.baseline_until AS baseline,
          g.completed_at>=b.since AS current_period,
          g.owner_id IS DISTINCT FROM $2::uuid AND t.run_id IS NOT NULL
          AND coalesce(g.challenge->>'comparison','false')<>'true' AS trial
        FROM playne_games g CROSS JOIN bounds b
        LEFT JOIN playne_guest_trials t ON t.run_id=g.id AND t.game='pressure'
        WHERE g.game='pressure' AND (g.completed_at>=b.since OR
          g.completed_at BETWEEN b.baseline_from AND b.baseline_until+interval '30 minutes')
      ), trials AS (
        SELECT a.id, a.score_units=0 AS zero, a.baseline AND NOT a.current_period AS baseline,
          a.published_at <= a.completed_at+interval '30 minutes' AS saved,
          bool_or(n.id IS NOT NULL) AS replayed
        FROM attempts a LEFT JOIN attempts n ON n.browser_hash=a.browser_hash AND n.created_at>a.completed_at
          AND n.completed_at<=a.completed_at+interval '30 minutes'
        WHERE a.trial AND ((a.baseline AND NOT a.current_period)
          OR (a.current_period AND a.completed_at<=now()-interval '30 minutes'))
        GROUP BY a.id,a.score_units,a.completed_at,a.published_at,a.baseline,a.current_period
      )
      SELECT baseline,zero, count(*)::int AS total, count(*) FILTER(WHERE saved)::int AS saved,
        count(*) FILTER(WHERE replayed)::int AS replayed FROM trials GROUP BY baseline,zero
    `,
            [days, admin],
          )
        : undefined;
    return { groups: groups.rows, outcomes: outcomes?.rows };
  });
}
